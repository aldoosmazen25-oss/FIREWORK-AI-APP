import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import type {
  PortfolioItem,
  SocialLinks,
  ToolExecutionTrace,
  UserPreferences,
  WorkHistoryItem,
} from '../db/schema';
import type {
  AiConversationRecord,
  AiMessageRecord,
  CategoryRecord,
  ConversationRecord,
  EngagementRecord,
  FreelancerSummary,
  MessageRecord,
  MilestoneRecord,
  NotificationRecord,
  ProjectRecord,
  ProposalRecord,
  SavedItemRecord,
  TaskRecord,
  UserProfile,
  WorkspaceNoteRecord,
} from '../types/app';
import {
  canTransitionProposal,
  computeEngagementProgress,
  computeSkillMatchRatio,
  resolveAvailabilityForMode,
  validateProjectInput,
  validateProposalInput,
  validateTaskInput,
  type AccountType,
  type AppMode,
  type AvailabilityStatus,
  type ProposalStatus,
} from '../utils/domain';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const ADMIN_EMAIL = 'aldoosmazen25@gmail.com';

function sanitizeSafeHttpUrl(raw?: unknown, maxLen = 1000): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString().slice(0, maxLen);
  } catch {
    return null;
  }
}

function sanitizeSocialLinks(raw: unknown): SocialLinks {
  if (!raw || typeof raw !== 'object') return {};
  const result: SocialLinks = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const safe = sanitizeSafeHttpUrl(v, 500);
    if (safe) {
      result[k as keyof SocialLinks] = safe;
    }
  }
  return result;
}

function sanitizePortfolioItems(raw: unknown): PortfolioItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 30).map((item) => {
    const entry = (item ?? {}) as PortfolioItem;
    return {
      ...entry,
      url: entry.url ? sanitizeSafeHttpUrl(entry.url, 1000) ?? '' : '',
    };
  });
}

const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'system',
  density: 'comfortable',
  defaultWorkspace: 'dashboard',
  workModeAutoPrioritize: true,
  sleepModeMuteNonEssential: true,
  notifyMessages: true,
  notifyProjects: true,
  notifyProposals: true,
  notifyDeadlines: true,
  notifyAi: true,
  marketingEmails: false,
  profileVisibility: 'public',
  discoverable: true,
  aiResponseStyle: 'concise',
  aiUseContext: true,
};

export const DEFAULT_CATEGORIES: CategoryRecord[] = [
  {
    id: 1,
    slug: 'software-engineering',
    nameEn: 'Software Engineering',
    nameAr: 'هندسة البرمجيات',
    description: 'Full-stack web, mobile, backend APIs, and cloud systems',
    active: true,
  },
  {
    id: 2,
    slug: 'product-design',
    nameEn: 'Product & UI/UX Design',
    nameAr: 'تصميم المنتجات وواجهات المستخدم',
    description: 'Interface architecture, design systems, and prototyping',
    active: true,
  },
  {
    id: 3,
    slug: 'ai-data',
    nameEn: 'AI & Data Systems',
    nameAr: 'الذكاء الاصطناعي والبيانات',
    description: 'Machine learning, LLM orchestration, and analytics pipelines',
    active: true,
  },
  {
    id: 4,
    slug: 'brand-visual',
    nameEn: 'Brand & Visual Identity',
    nameAr: 'الهوية البصرية والعلامات التجارية',
    description: 'Visual systems, typography, editorial, and motion design',
    active: true,
  },
  {
    id: 5,
    slug: 'business-strategy',
    nameEn: 'Operations & Strategy',
    nameAr: 'العمليات والاستراتيجية',
    description: 'Product management, business operations, and advisory',
    active: true,
  },
  {
    id: 6,
    slug: 'writing-localization',
    nameEn: 'Technical Writing & Localization',
    nameAr: 'الكتابة التقنية والتعريب',
    description: 'Documentation, bilingual Arabic/English copy, and research',
    active: true,
  },
];

let lastId = 0;
function nextSafeId(): number {
  const candidate = Date.now() * 100 + Math.floor(Math.random() * 100);
  if (candidate <= lastId) {
    lastId += 1;
    return lastId;
  }
  lastId = candidate;
  return candidate;
}

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) return value;
  return new Date().toISOString();
}

function toNullableIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) return value;
  return null;
}

function clampStr(value: unknown, maxLen: number, fallback = ''): string {
  const str = typeof value === 'string' ? value.trim() : fallback;
  return str.slice(0, maxLen);
}

function clampOptStr(value: unknown, maxLen: number): string | null {
  if (value === null || value === undefined) return null;
  const str = String(value).trim();
  return str ? str.slice(0, maxLen) : null;
}

function toInt(value: unknown, fallback = 0, min = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.round(num));
}

function toOptInt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.round(num);
}

function sanitizeStringList(value: unknown, maxItems: number, maxLen = 60): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const s = String(item ?? '').trim().slice(0, maxLen);
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function isValidExperienceLevel(val: unknown): val is 'entry' | 'mid' | 'senior' | 'principal' {
  return val === 'entry' || val === 'mid' || val === 'senior' || val === 'principal';
}

function isValidProjectType(val: unknown): val is 'one-time' | 'ongoing' | 'retainer' {
  return val === 'one-time' || val === 'ongoing' || val === 'retainer';
}

function isValidProjectStatus(val: unknown): val is 'draft' | 'open' | 'in_progress' | 'completed' | 'closed' {
  return val === 'draft' || val === 'open' || val === 'in_progress' || val === 'completed' || val === 'closed';
}

function isValidBudgetType(val: unknown): val is 'fixed' | 'hourly' {
  return val === 'fixed' || val === 'hourly';
}

function isValidAvailability(val: unknown): val is AvailabilityStatus {
  return val === 'available' || val === 'busy' || val === 'offline';
}

function isValidMode(val: unknown): val is AppMode {
  return val === 'work' || val === 'sleep';
}

function isValidTaskStatus(val: unknown): val is 'todo' | 'in_progress' | 'review' | 'completed' {
  return val === 'todo' || val === 'in_progress' || val === 'review' || val === 'completed';
}

function isValidPriority(val: unknown): val is 'low' | 'medium' | 'high' {
  return val === 'low' || val === 'medium' || val === 'high';
}

function isValidMilestoneStatus(val: unknown): val is 'pending' | 'in_progress' | 'submitted' | 'approved' {
  return val === 'pending' || val === 'in_progress' || val === 'submitted' || val === 'approved';
}

function isValidSafeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function createHttpError(message: string, status: number, extra?: Record<string, unknown>) {
  return Object.assign(new Error(message), { status, ...extra });
}

function requireCurrentUser() {
  const user = auth.currentUser;
  if (!user) {
    throw createHttpError('Please sign in to continue.', 401, {
      errorCode: 'missing_auth_header',
    });
  }
  return user;
}

function isCurrentUserVerifiedAdmin(): boolean {
  const user = auth.currentUser;
  return Boolean(user && user.email === ADMIN_EMAIL && user.emailVerified);
}

function mapUserDoc(data: DocumentData): UserProfile {
  const prefs = (data.preferences ?? {}) as Partial<UserPreferences>;
  return {
    uid: String(data.uid ?? ''),
    email: String(data.email ?? ''),
    fullName: String(data.fullName ?? 'Member'),
    photoUrl: data.photoUrl ? String(data.photoUrl) : null,
    accountType: data.accountType === 'client' ? 'client' : 'freelancer',
    role: data.role === 'admin' ? 'admin' : 'user',
    accountStatus: data.accountStatus === 'suspended' ? 'suspended' : 'active',
    title: String(data.title ?? ''),
    bio: String(data.bio ?? ''),
    country: String(data.country ?? ''),
    preferredLanguage: data.preferredLanguage === 'ar' ? 'ar' : 'en',
    mode: isValidMode(data.mode) ? data.mode : 'work',
    availability: isValidAvailability(data.availability) ? data.availability : 'available',
    experienceLevel: isValidExperienceLevel(data.experienceLevel) ? data.experienceLevel : 'mid',
    hourlyRate: toOptInt(data.hourlyRate),
    skills: Array.isArray(data.skills) ? data.skills.map(String) : [],
    interests: Array.isArray(data.interests) ? data.interests.map(String) : [],
    preferredCategories: Array.isArray(data.preferredCategories)
      ? data.preferredCategories.map(String)
      : [],
    socialLinks: (data.socialLinks ?? {}) as SocialLinks,
    portfolio: Array.isArray(data.portfolio) ? (data.portfolio as PortfolioItem[]) : [],
    workHistory: Array.isArray(data.workHistory) ? (data.workHistory as WorkHistoryItem[]) : [],
    preferences: {
      ...DEFAULT_PREFERENCES,
      ...prefs,
    },
    onboardingCompleted: Boolean(data.onboardingCompleted),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function mapPublicProfileDoc(data: DocumentData): FreelancerSummary {
  return {
    uid: String(data.uid ?? ''),
    fullName: String(data.fullName ?? 'Member'),
    photoUrl: data.photoUrl ? String(data.photoUrl) : null,
    title: String(data.title ?? ''),
    bio: String(data.bio ?? ''),
    country: String(data.country ?? ''),
    availability: isValidAvailability(data.availability) ? data.availability : 'available',
    mode: isValidMode(data.mode) ? data.mode : 'work',
    experienceLevel: isValidExperienceLevel(data.experienceLevel) ? data.experienceLevel : 'mid',
    hourlyRate: toOptInt(data.hourlyRate),
    skills: Array.isArray(data.skills) ? data.skills.map(String) : [],
    preferredCategories: Array.isArray(data.preferredCategories)
      ? data.preferredCategories.map(String)
      : [],
    portfolio: Array.isArray(data.portfolio) ? (data.portfolio as PortfolioItem[]) : [],
    workHistory: Array.isArray(data.workHistory) ? (data.workHistory as WorkHistoryItem[]) : [],
    socialLinks: (data.socialLinks ?? {}) as SocialLinks,
  };
}

function mapCategoryDoc(data: DocumentData): CategoryRecord {
  return {
    id: toInt(data.id, 1, 1),
    slug: String(data.slug ?? ''),
    nameEn: String(data.nameEn ?? ''),
    nameAr: String(data.nameAr ?? ''),
    description: String(data.description ?? ''),
    active: Boolean(data.active),
  };
}

function mapProjectDoc(data: DocumentData, client?: FreelancerSummary | null): ProjectRecord {
  return {
    id: toInt(data.id, 1, 1),
    clientUid: String(data.clientUid ?? ''),
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    category: String(data.category ?? ''),
    skills: Array.isArray(data.skills) ? data.skills.map(String) : [],
    budgetType: isValidBudgetType(data.budgetType) ? data.budgetType : 'fixed',
    budgetMin: toInt(data.budgetMin, 0, 0),
    budgetMax: toOptInt(data.budgetMax),
    duration: String(data.duration ?? ''),
    experienceLevel: isValidExperienceLevel(data.experienceLevel) ? data.experienceLevel : 'mid',
    projectType: isValidProjectType(data.projectType) ? data.projectType : 'one-time',
    remote: data.remote !== false,
    requirements: String(data.requirements ?? ''),
    deadline: data.deadline ? String(data.deadline) : null,
    status: String(data.status ?? 'open'),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    ...(client
      ? {
          client: {
            uid: client.uid,
            fullName: client.fullName,
            title: client.title,
            country: client.country,
            photoUrl: client.photoUrl,
          },
        }
      : {}),
  };
}

function mapTaskDoc(data: DocumentData): TaskRecord {
  return {
    id: toInt(data.id, 1, 1),
    ownerUid: String(data.ownerUid ?? ''),
    assigneeUid: data.assigneeUid ? String(data.assigneeUid) : null,
    projectId: toOptInt(data.projectId),
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    status: isValidTaskStatus(data.status) ? data.status : 'todo',
    priority: isValidPriority(data.priority) ? data.priority : 'medium',
    dueDate: data.dueDate ? String(data.dueDate) : null,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function mapNotificationDoc(data: DocumentData): NotificationRecord {
  return {
    id: toInt(data.id, 1, 1),
    userUid: String(data.userUid ?? ''),
    type: String(data.type ?? 'system'),
    title: String(data.title ?? ''),
    body: String(data.body ?? ''),
    targetPage: data.targetPage ? String(data.targetPage) : null,
    targetId: data.targetId ? String(data.targetId) : null,
    essential: Boolean(data.essential),
    read: Boolean(data.read),
    createdAt: toIso(data.createdAt),
  };
}

function mapNoteDoc(data: DocumentData): WorkspaceNoteRecord {
  return {
    id: toInt(data.id, 1, 1),
    title: String(data.title ?? ''),
    content: String(data.content ?? ''),
    pinned: Boolean(data.pinned),
    colorTag: String(data.colorTag ?? 'default'),
    updatedAt: toIso(data.updatedAt ?? data.createdAt),
  };
}

function mapMilestoneDoc(data: DocumentData): MilestoneRecord {
  return {
    id: toInt(data.id, 1, 1),
    engagementId: toInt(data.engagementId, 1, 1),
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    amount: toInt(data.amount, 0, 0),
    dueDate: data.dueDate ? String(data.dueDate) : null,
    status: isValidMilestoneStatus(data.status) ? data.status : 'pending',
  };
}

function mapMessageDoc(data: DocumentData): MessageRecord {
  return {
    id: toInt(data.id, 1, 1),
    conversationId: toInt(data.conversationId, 1, 1),
    senderUid: String(data.senderUid ?? ''),
    body: String(data.body ?? ''),
    attachmentName: data.attachmentName ? String(data.attachmentName) : null,
    attachmentUrl: data.attachmentUrl ? String(data.attachmentUrl) : null,
    readAt: toNullableIso(data.readAt),
    createdAt: toIso(data.createdAt),
  };
}

function mapAiConversationDoc(data: DocumentData): AiConversationRecord {
  return {
    id: toInt(data.id, 1, 1),
    title: String(data.title ?? 'New chat'),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt ?? data.createdAt),
  };
}

function mapAiMessageDoc(data: DocumentData): AiMessageRecord {
  return {
    id: toInt(data.id, 1, 1),
    conversationId: toInt(data.conversationId, 1, 1),
    role: data.role === 'model' ? 'model' : 'user',
    content: String(data.content ?? ''),
    toolCalls: Array.isArray(data.toolCalls) ? (data.toolCalls as ToolExecutionTrace[]) : [],
    createdAt: toIso(data.createdAt),
  };
}

async function fetchPublicProfilesByUids(uids: string[]): Promise<Map<string, FreelancerSummary>> {
  const unique = Array.from(new Set(uids.filter(Boolean))).slice(0, 40);
  const map = new Map<string, FreelancerSummary>();
  await Promise.all(
    unique.map(async (uid) => {
      try {
        const snap = await getDoc(doc(db, 'public_profiles', uid));
        if (snap.exists()) {
          map.set(uid, mapPublicProfileDoc(snap.data()));
        }
      } catch {
        // Ignore individual missing profiles
      }
    }),
  );
  return map;
}

async function syncPublicProfileDoc(profile: UserProfile): Promise<void> {
  const discoverable =
    profile.preferences.discoverable !== false && profile.preferences.profileVisibility !== 'private';
  const payload = {
    uid: profile.uid,
    fullName: clampStr(profile.fullName, 160, 'Member'),
    photoUrl: clampOptStr(profile.photoUrl, 1000),
    title: clampStr(profile.title, 160, ''),
    bio: clampStr(profile.bio, 3000, ''),
    country: clampStr(profile.country, 100, ''),
    availability: profile.availability,
    mode: profile.mode,
    experienceLevel: isValidExperienceLevel(profile.experienceLevel) ? profile.experienceLevel : 'mid',
    hourlyRate: toOptInt(profile.hourlyRate),
    skills: sanitizeStringList(profile.skills, 40),
    preferredCategories: sanitizeStringList(profile.preferredCategories, 20),
    portfolio: sanitizePortfolioItems(profile.portfolio),
    workHistory: (profile.workHistory ?? []).slice(0, 30),
    socialLinks: sanitizeSocialLinks(profile.socialLinks),
    discoverable,
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'public_profiles', profile.uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `public_profiles/${profile.uid}`);
  }
}

async function logUserActivity(
  userUid: string,
  action: string,
  entityType: string,
  entityId: string | null,
  summary: string,
): Promise<void> {
  const id = nextSafeId();
  try {
    await setDoc(doc(db, 'activity_logs', String(id)), {
      id,
      userUid,
      action: clampStr(action, 80, 'action'),
      entityType: clampStr(entityType, 64, 'entity'),
      entityId: clampOptStr(entityId, 128),
      summary: clampStr(summary, 500, 'Activity'),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal activity log
  }
}

async function createNotificationDoc(params: {
  userUid: string;
  type: string;
  title: string;
  body: string;
  targetPage?: string | null;
  targetId?: string | null;
  essential?: boolean;
}): Promise<void> {
  if (!params.userUid) return;
  const id = nextSafeId();
  try {
    await setDoc(doc(db, 'notifications', String(id)), {
      id,
      userUid: params.userUid,
      type: clampStr(params.type, 64, 'system'),
      title: clampStr(params.title, 200, 'Notification'),
      body: clampStr(params.body, 1000, ''),
      targetPage: clampOptStr(params.targetPage, 64),
      targetId: clampOptStr(params.targetId, 128),
      essential: Boolean(params.essential),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal notification delivery
  }
}

// =============================================================================
// Auth Sync & User Profile
// =============================================================================

export async function syncCurrentUserProfile(overrides?: {
  email?: string;
  fullName?: string;
  photoUrl?: string | null;
}): Promise<UserProfile> {
  const fbUser = requireCurrentUser();
  const ref = doc(db, 'users', fbUser.uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
  }

  if (existingSnap.exists()) {
    const profile = mapUserDoc(existingSnap.data());
    // Ensure public profile doc exists so marketplace/directory always resolves client details.
    const pubRef = doc(db, 'public_profiles', fbUser.uid);
    try {
      const pubSnap = await getDoc(pubRef);
      if (!pubSnap.exists()) {
        await syncPublicProfileDoc(profile);
      }
    } catch {
      // Non-fatal
    }
    return profile;
  }

  const email = clampStr(overrides?.email || fbUser.email || '', 320, '');
  const fullName = clampStr(
    overrides?.fullName || fbUser.displayName || email.split('@')[0] || 'Member',
    160,
    'Member',
  );
  const photoUrl = clampOptStr(overrides?.photoUrl ?? fbUser.photoURL ?? null, 1000);
  const role: 'user' | 'admin' =
    fbUser.email === ADMIN_EMAIL && fbUser.emailVerified ? 'admin' : 'user';

  const newUserData = {
    uid: fbUser.uid,
    email,
    fullName,
    photoUrl,
    accountType: 'freelancer' as AccountType,
    role,
    accountStatus: 'active' as const,
    title: '',
    bio: '',
    country: '',
    preferredLanguage: 'en' as const,
    mode: 'work' as AppMode,
    availability: 'available' as AvailabilityStatus,
    experienceLevel: 'mid' as const,
    hourlyRate: null,
    skills: [] as string[],
    interests: [] as string[],
    preferredCategories: [] as string[],
    socialLinks: {},
    portfolio: [],
    workHistory: [],
    preferences: { ...DEFAULT_PREFERENCES },
    onboardingCompleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, newUserData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${fbUser.uid}`);
  }

  const savedSnap = await getDoc(ref);
  const createdProfile = mapUserDoc(savedSnap.data() ?? newUserData);
  await syncPublicProfileDoc(createdProfile);
  return createdProfile;
}

async function getMyUserProfile(): Promise<UserProfile> {
  return syncCurrentUserProfile();
}

async function updateMyUserProfile(patch: Record<string, unknown>): Promise<UserProfile> {
  const fbUser = requireCurrentUser();
  const current = await syncCurrentUserProfile();
  const ref = doc(db, 'users', fbUser.uid);

  const nextPrefs: UserPreferences = {
    ...current.preferences,
    ...(patch.preferences && typeof patch.preferences === 'object'
      ? (patch.preferences as Partial<UserPreferences>)
      : {}),
  };

  const nextMode: AppMode = isValidMode(patch.mode) ? patch.mode : current.mode;
  const nextAvailability: AvailabilityStatus = isValidAvailability(patch.availability)
    ? patch.availability
    : current.availability;

  const updates = {
    email: clampStr(patch.email ?? current.email, 320, current.email),
    fullName: clampStr(patch.fullName ?? current.fullName, 160, current.fullName),
    photoUrl: patch.photoUrl !== undefined ? clampOptStr(patch.photoUrl, 1000) : current.photoUrl,
    accountType:
      patch.accountType === 'client' || patch.accountType === 'freelancer'
        ? patch.accountType
        : current.accountType,
    title: patch.title !== undefined ? clampStr(patch.title, 160, '') : current.title,
    bio: patch.bio !== undefined ? clampStr(patch.bio, 3000, '') : current.bio,
    country: patch.country !== undefined ? clampStr(patch.country, 100, '') : current.country,
    preferredLanguage:
      patch.preferredLanguage === 'ar' || patch.preferredLanguage === 'en'
        ? patch.preferredLanguage
        : current.preferredLanguage,
    mode: nextMode,
    availability: nextAvailability,
    experienceLevel: isValidExperienceLevel(patch.experienceLevel)
      ? patch.experienceLevel
      : isValidExperienceLevel(current.experienceLevel)
        ? current.experienceLevel
        : 'mid',
    hourlyRate: patch.hourlyRate !== undefined ? toOptInt(patch.hourlyRate) : current.hourlyRate,
    skills: patch.skills !== undefined ? sanitizeStringList(patch.skills, 40) : current.skills,
    interests:
      patch.interests !== undefined ? sanitizeStringList(patch.interests, 40) : current.interests,
    preferredCategories:
      patch.preferredCategories !== undefined
        ? sanitizeStringList(patch.preferredCategories, 20)
        : current.preferredCategories,
    socialLinks:
      patch.socialLinks && typeof patch.socialLinks === 'object'
        ? sanitizeSocialLinks(patch.socialLinks)
        : sanitizeSocialLinks(current.socialLinks),
    portfolio: Array.isArray(patch.portfolio)
      ? sanitizePortfolioItems(patch.portfolio)
      : sanitizePortfolioItems(current.portfolio),
    workHistory: Array.isArray(patch.workHistory)
      ? (patch.workHistory as WorkHistoryItem[]).slice(0, 30)
      : current.workHistory,
    preferences: nextPrefs,
    onboardingCompleted:
      patch.onboardingCompleted !== undefined
        ? Boolean(patch.onboardingCompleted)
        : current.onboardingCompleted,
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(ref, updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${fbUser.uid}`);
  }

  const nextProfile: UserProfile = {
    ...current,
    ...updates,
    updatedAt: new Date().toISOString(),
  };
  await syncPublicProfileDoc(nextProfile);
  return nextProfile;
}

async function setMyMode(mode: AppMode): Promise<UserProfile> {
  if (mode !== 'work' && mode !== 'sleep') {
    throw createHttpError('Mode must be "work" or "sleep".', 400);
  }
  const current = await syncCurrentUserProfile();
  const availability = resolveAvailabilityForMode(mode, current.availability);
  const updated = await updateMyUserProfile({ mode, availability });
  await logUserActivity(
    current.uid,
    'mode_changed',
    'user',
    current.uid,
    `Switched operating mode to ${mode === 'work' ? 'Work Mode' : 'Sleep Mode'}.`,
  );
  return updated;
}

// =============================================================================
// Categories
// =============================================================================

async function listCategoriesFirestore(onlyActive = true): Promise<CategoryRecord[]> {
  try {
    const q = onlyActive
      ? query(collection(db, 'categories'), where('active', '==', true), limit(50))
      : query(collection(db, 'categories'), limit(50));
    const snap = await getDocs(q);
    if (snap.empty) {
      return DEFAULT_CATEGORIES;
    }
    return snap.docs
      .map((d) => mapCategoryDoc(d.data()))
      .sort((a, b) => a.nameEn.localeCompare(b.nameEn));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'categories');
  }
}

async function createCategoryFirestore(input: Record<string, unknown>): Promise<CategoryRecord> {
  if (!isCurrentUserVerifiedAdmin()) {
    throw createHttpError('Administrator access required.', 403);
  }
  const slug = isValidSafeSlug(String(input.slug ?? ''));
  const nameEn = clampStr(input.nameEn, 120, '');
  const nameAr = clampStr(input.nameAr, 120, '');
  if (!slug || !nameEn || !nameAr) {
    throw createHttpError('Slug, English name, and Arabic name are required.', 400);
  }
  const id = nextSafeId();
  const payload = {
    id,
    slug,
    nameEn,
    nameAr,
    description: clampStr(input.description, 500, ''),
    active: input.active !== false,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'categories', slug), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `categories/${slug}`);
  }
  return {
    id,
    slug,
    nameEn,
    nameAr,
    description: payload.description,
    active: payload.active,
  };
}

// =============================================================================
// Projects
// =============================================================================

async function listProjectsFirestore(params: URLSearchParams): Promise<ProjectRecord[]> {
  const fbUser = auth.currentUser;
  const mine = params.get('mine') === 'true';
  const statusFilter = params.get('status') || 'open';

  let rawDocs: DocumentData[] = [];
  try {
    if (mine && fbUser) {
      const q = query(
        collection(db, 'projects'),
        where('clientUid', '==', fbUser.uid),
        limit(50),
      );
      const snap = await getDocs(q);
      rawDocs = snap.docs.map((d) => d.data());
    } else if (isCurrentUserVerifiedAdmin() && statusFilter === 'all') {
      const snap = await getDocs(query(collection(db, 'projects'), limit(80)));
      rawDocs = snap.docs.map((d) => d.data());
    } else {
      const q = query(
        collection(db, 'projects'),
        where('status', '==', 'open'),
        limit(60),
      );
      const snap = await getDocs(q);
      rawDocs = snap.docs.map((d) => d.data());
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'projects');
  }

  const clientMap = await fetchPublicProfilesByUids(rawDocs.map((d) => String(d.clientUid ?? '')));
  let list = rawDocs.map((d) => mapProjectDoc(d, clientMap.get(String(d.clientUid ?? '')) ?? null));

  // Client-side filtering
  const qText = (params.get('q') || '').trim().toLowerCase();
  const category = (params.get('category') || '').trim().toLowerCase();
  const skill = (params.get('skill') || '').trim().toLowerCase();
  const projectType = (params.get('projectType') || '').trim();
  const experienceLevel = (params.get('experienceLevel') || '').trim();
  const remoteOnly = params.get('remote') === 'true';
  const budgetMin = params.get('budgetMin') ? Number(params.get('budgetMin')) : null;
  const budgetMax = params.get('budgetMax') ? Number(params.get('budgetMax')) : null;

  list = list.filter((p) => {
    if (mine && statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (category && category !== 'all' && p.category.toLowerCase() !== category) return false;
    if (projectType && p.projectType !== projectType) return false;
    if (experienceLevel && p.experienceLevel !== experienceLevel) return false;
    if (remoteOnly && !p.remote) return false;
    if (budgetMin !== null && Number.isFinite(budgetMin) && p.budgetMin < budgetMin) return false;
    if (
      budgetMax !== null &&
      Number.isFinite(budgetMax) &&
      (p.budgetMax ?? p.budgetMin) > budgetMax
    ) {
      return false;
    }
    if (skill && !p.skills.some((s) => s.toLowerCase().includes(skill))) return false;
    if (qText) {
      const hay = `${p.title} ${p.description} ${p.category} ${p.skills.join(' ')}`.toLowerCase();
      if (!hay.includes(qText)) return false;
    }
    return true;
  });

  list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return list;
}

async function getProjectByIdFirestore(projectId: number): Promise<ProjectRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'projects', String(projectId)));
    if (!snap.exists()) return null;
    const data = snap.data();
    const clientMap = await fetchPublicProfilesByUids([String(data.clientUid ?? '')]);
    return mapProjectDoc(data, clientMap.get(String(data.clientUid ?? '')) ?? null);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `projects/${projectId}`);
  }
}

async function createProjectFirestore(body: Record<string, unknown>): Promise<ProjectRecord> {
  const fbUser = requireCurrentUser();
  const validation = validateProjectInput(body as Parameters<typeof validateProjectInput>[0]);
  if (!validation.valid) {
    throw createHttpError('Validation failed.', 400, { errors: validation.errors });
  }

  const id = nextSafeId();
  const budgetMin = toInt(body.budgetMin, 1, 0);
  const budgetMax = toOptInt(body.budgetMax);
  const payload = {
    id,
    clientUid: fbUser.uid,
    title: clampStr(body.title, 200, ''),
    description: clampStr(body.description, 8000, ''),
    category: clampStr(body.category, 100, ''),
    skills: sanitizeStringList(body.skills, 30),
    budgetType: isValidBudgetType(body.budgetType) ? body.budgetType : 'fixed',
    budgetMin,
    budgetMax: budgetMax !== null && budgetMax >= budgetMin ? budgetMax : null,
    duration: clampStr(body.duration, 100, '2-4 weeks'),
    experienceLevel: isValidExperienceLevel(body.experienceLevel) ? body.experienceLevel : 'mid',
    projectType: isValidProjectType(body.projectType) ? body.projectType : 'one-time',
    remote: body.remote !== false,
    requirements: clampStr(body.requirements, 4000, ''),
    deadline: clampOptStr(body.deadline, 40),
    status: isValidProjectStatus(body.status) ? body.status : 'open',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'projects', String(id)), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `projects/${id}`);
  }

  await logUserActivity(
    fbUser.uid,
    'project_created',
    'project',
    String(id),
    `Published project: ${payload.title}`,
  );
  const nowIso = new Date().toISOString();
  return mapProjectDoc({ ...payload, createdAt: nowIso, updatedAt: nowIso });
}

async function updateProjectFirestore(
  projectId: number,
  body: Record<string, unknown>,
): Promise<ProjectRecord> {
  const fbUser = requireCurrentUser();
  const ref = doc(db, 'projects', String(projectId));
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `projects/${projectId}`);
  }
  if (!snap.exists()) {
    throw createHttpError('Project not found.', 404);
  }
  const existing = snap.data();
  const isAdmin = isCurrentUserVerifiedAdmin();
  if (existing.clientUid !== fbUser.uid && !isAdmin) {
    throw createHttpError('You do not have permission to edit this project.', 403);
  }

  const nextBudgetMin =
    body.budgetMin !== undefined ? toInt(body.budgetMin, 0, 0) : toInt(existing.budgetMin, 0, 0);
  const nextBudgetMax =
    body.budgetMax !== undefined ? toOptInt(body.budgetMax) : toOptInt(existing.budgetMax);

  const updates = {
    title: body.title !== undefined ? clampStr(body.title, 200, String(existing.title)) : existing.title,
    description:
      body.description !== undefined
        ? clampStr(body.description, 8000, String(existing.description))
        : existing.description,
    category:
      body.category !== undefined
        ? clampStr(body.category, 100, String(existing.category))
        : existing.category,
    skills: body.skills !== undefined ? sanitizeStringList(body.skills, 30) : existing.skills ?? [],
    budgetType: isValidBudgetType(body.budgetType) ? body.budgetType : existing.budgetType,
    budgetMin: nextBudgetMin,
    budgetMax: nextBudgetMax,
    duration:
      body.duration !== undefined
        ? clampStr(body.duration, 100, String(existing.duration))
        : existing.duration,
    experienceLevel: isValidExperienceLevel(body.experienceLevel)
      ? body.experienceLevel
      : existing.experienceLevel,
    projectType: isValidProjectType(body.projectType) ? body.projectType : existing.projectType,
    remote: body.remote !== undefined ? Boolean(body.remote) : Boolean(existing.remote),
    requirements:
      body.requirements !== undefined
        ? clampStr(body.requirements, 4000, '')
        : existing.requirements ?? '',
    deadline: body.deadline !== undefined ? clampOptStr(body.deadline, 40) : existing.deadline ?? null,
    status: isValidProjectStatus(body.status) ? body.status : existing.status,
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(ref, updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}`);
  }
  return mapProjectDoc({ ...existing, ...updates, updatedAt: new Date().toISOString() });
}

// =============================================================================
// Freelancers Directory
// =============================================================================

async function listFreelancersFirestore(params: URLSearchParams): Promise<FreelancerSummary[]> {
  let docs: DocumentData[] = [];
  try {
    const q = query(
      collection(db, 'public_profiles'),
      where('discoverable', '==', true),
      limit(60),
    );
    const snap = await getDocs(q);
    docs = snap.docs.map((d) => d.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'public_profiles');
  }

  let list = docs.map(mapPublicProfileDoc);
  const qText = (params.get('q') || '').trim().toLowerCase();
  const skill = (params.get('skill') || '').trim().toLowerCase();
  const category = (params.get('category') || '').trim().toLowerCase();
  const availability = (params.get('availability') || '').trim();
  const experienceLevel = (params.get('experienceLevel') || '').trim();

  list = list.filter((f) => {
    if (availability && f.availability !== availability) return false;
    if (experienceLevel && f.experienceLevel !== experienceLevel) return false;
    if (category && !f.preferredCategories.some((c) => c.toLowerCase() === category)) return false;
    if (skill && !f.skills.some((s) => s.toLowerCase().includes(skill))) return false;
    if (qText) {
      const hay = `${f.fullName} ${f.title} ${f.bio} ${f.skills.join(' ')} ${f.country}`.toLowerCase();
      if (!hay.includes(qText)) return false;
    }
    return true;
  });

  return list;
}

// =============================================================================
// Proposals
// =============================================================================

async function listUserProposalsFirestore(): Promise<{
  sent: ProposalRecord[];
  received: ProposalRecord[];
}> {
  const fbUser = requireCurrentUser();
  let sentDocs: DocumentData[] = [];
  let recvDocs: DocumentData[] = [];
  try {
    const [sentSnap, recvSnap] = await Promise.all([
      getDocs(
        query(collection(db, 'proposals'), where('freelancerUid', '==', fbUser.uid), limit(50)),
      ),
      getDocs(
        query(collection(db, 'proposals'), where('projectClientUid', '==', fbUser.uid), limit(50)),
      ),
    ]);
    sentDocs = sentSnap.docs.map((d) => d.data());
    recvDocs = recvSnap.docs.map((d) => d.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'proposals');
  }

  const projectIds = Array.from(
    new Set([...sentDocs, ...recvDocs].map((d) => Number(d.projectId)).filter((n) => n > 0)),
  );
  const projectMap = new Map<number, DocumentData>();
  await Promise.all(
    projectIds.slice(0, 40).map(async (pid) => {
      try {
        const snap = await getDoc(doc(db, 'projects', String(pid)));
        if (snap.exists()) projectMap.set(pid, snap.data());
      } catch {
        // Ignore inaccessible project
      }
    }),
  );

  const freelancerMap = await fetchPublicProfilesByUids(
    recvDocs.map((d) => String(d.freelancerUid ?? '')),
  );

  const sent: ProposalRecord[] = sentDocs
    .map((d) => {
      const proj = projectMap.get(Number(d.projectId));
      return {
        id: toInt(d.id, 1, 1),
        projectId: toInt(d.projectId, 1, 1),
        freelancerUid: String(d.freelancerUid ?? ''),
        approach: String(d.approach ?? ''),
        estimatedDuration: String(d.estimatedDuration ?? ''),
        proposedBudget: toInt(d.proposedBudget, 0, 0),
        status: String(d.status ?? 'submitted'),
        createdAt: toIso(d.createdAt),
        projectTitle: proj ? String(proj.title ?? '') : undefined,
        projectCategory: proj ? String(proj.category ?? '') : undefined,
        projectStatus: proj ? String(proj.status ?? '') : undefined,
      };
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const received: ProposalRecord[] = recvDocs
    .map((d) => {
      const proj = projectMap.get(Number(d.projectId));
      const fl = freelancerMap.get(String(d.freelancerUid ?? ''));
      return {
        id: toInt(d.id, 1, 1),
        projectId: toInt(d.projectId, 1, 1),
        freelancerUid: String(d.freelancerUid ?? ''),
        approach: String(d.approach ?? ''),
        estimatedDuration: String(d.estimatedDuration ?? ''),
        proposedBudget: toInt(d.proposedBudget, 0, 0),
        status: String(d.status ?? 'submitted'),
        createdAt: toIso(d.createdAt),
        projectTitle: proj ? String(proj.title ?? '') : undefined,
        freelancer: fl
          ? {
              uid: fl.uid,
              fullName: fl.fullName,
              title: fl.title,
              photoUrl: fl.photoUrl,
              skills: fl.skills,
              portfolio: fl.portfolio,
            }
          : undefined,
      };
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  return { sent, received };
}

async function submitProposalFirestore(body: Record<string, unknown>): Promise<ProposalRecord> {
  const fbUser = requireCurrentUser();
  const validation = validateProposalInput(body as Parameters<typeof validateProposalInput>[0]);
  if (!validation.valid) {
    throw createHttpError('Validation failed.', 400, { errors: validation.errors });
  }
  const projectId = toInt(body.projectId, 0, 0);
  const projectSnap = await getDoc(doc(db, 'projects', String(projectId)));
  if (!projectSnap.exists()) {
    throw createHttpError('Project not found.', 404);
  }
  const projectData = projectSnap.data();
  const projectClientUid = String(projectData.clientUid ?? '');
  if (projectClientUid === fbUser.uid) {
    throw createHttpError('You cannot submit a proposal to your own project.', 400);
  }
  if (projectData.status !== 'open') {
    throw createHttpError('Proposals can only be submitted to open projects.', 400);
  }

  const id = nextSafeId();
  const payload = {
    id,
    projectId,
    projectClientUid,
    freelancerUid: fbUser.uid,
    approach: clampStr(body.approach, 6000, ''),
    estimatedDuration: clampStr(body.estimatedDuration, 100, ''),
    proposedBudget: toInt(body.proposedBudget, 1, 0),
    status: 'submitted' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'proposals', String(id)), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `proposals/${id}`);
  }

  await createNotificationDoc({
    userUid: projectClientUid,
    type: 'proposal',
    title: 'New Proposal Received',
    body: `A freelancer submitted a proposal for "${String(projectData.title ?? 'your project')}".`,
    targetPage: 'my-projects',
    targetId: String(projectId),
    essential: true,
  });

  await logUserActivity(
    fbUser.uid,
    'proposal_submitted',
    'proposal',
    String(id),
    `Submitted proposal for "${String(projectData.title ?? 'project')}".`,
  );

  return {
    id,
    projectId,
    freelancerUid: fbUser.uid,
    approach: payload.approach,
    estimatedDuration: payload.estimatedDuration,
    proposedBudget: payload.proposedBudget,
    status: payload.status,
    createdAt: new Date().toISOString(),
  };
}

async function updateProposalStatusFirestore(
  proposalId: number,
  nextStatus: ProposalStatus,
): Promise<{ proposal: ProposalRecord; engagement?: EngagementRecord | null }> {
  const fbUser = requireCurrentUser();
  const propRef = doc(db, 'proposals', String(proposalId));
  let snap;
  try {
    snap = await getDoc(propRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `proposals/${proposalId}`);
  }
  if (!snap.exists()) {
    throw createHttpError('Proposal not found.', 404);
  }
  const existing = snap.data();
  const isClient = existing.projectClientUid === fbUser.uid;
  const isFreelancer = existing.freelancerUid === fbUser.uid;
  if (!isClient && !isFreelancer) {
    throw createHttpError('You are not authorized to modify this proposal.', 403);
  }
  const actorRole = isClient ? 'client' : 'freelancer';
  if (!canTransitionProposal(existing.status as ProposalStatus, nextStatus, actorRole)) {
    throw createHttpError(`Cannot transition proposal from "${existing.status}" to "${nextStatus}".`, 400);
  }

  try {
    await updateDoc(propRef, { status: nextStatus, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `proposals/${proposalId}`);
  }

  let createdEngagement: EngagementRecord | null = null;
  if (nextStatus === 'accepted' && isClient) {
    const projectId = Number(existing.projectId);
    const projectRef = doc(db, 'projects', String(projectId));
    const projectSnap = await getDoc(projectRef);
    const projectData = projectSnap.exists() ? projectSnap.data() : {};

    try {
      await updateDoc(projectRef, { status: 'in_progress', updatedAt: serverTimestamp() });
    } catch {
      // Non-fatal if already updated
    }

    const engId = nextSafeId();
    const agreedBudget = toInt(existing.proposedBudget, 0, 0);
    const engPayload = {
      id: engId,
      projectId,
      proposalId,
      clientUid: String(existing.projectClientUid),
      freelancerUid: String(existing.freelancerUid),
      projectTitle: clampStr(projectData.title, 200, 'Project Engagement'),
      projectCategory: clampStr(projectData.category, 100, ''),
      projectDescription: clampStr(projectData.description, 8000, ''),
      agreedBudget,
      progress: 0,
      status: 'active' as const,
      deadline: clampOptStr(projectData.deadline, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    // Commit parent engagement BEFORE creating milestone subcollection docs so Rules get() succeeds.
    try {
      await setDoc(doc(db, 'engagements', String(engId)), engPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `engagements/${engId}`);
    }

    const firstHalf = Math.round(agreedBudget / 2);
    const secondHalf = Math.max(0, agreedBudget - firstHalf);
    const m1Id = nextSafeId();
    const m2Id = m1Id + 1;
    const defaultMilestones = [
      {
        id: m1Id,
        engagementId: engId,
        title: 'Discovery & Architecture',
        description: 'Initial requirements alignment and technical blueprint.',
        amount: firstHalf,
        dueDate: null,
        status: 'in_progress' as const,
        createdAt: serverTimestamp(),
      },
      {
        id: m2Id,
        engagementId: engId,
        title: 'Delivery & Handoff',
        description: 'Final implementation, verification, and documentation.',
        amount: secondHalf,
        dueDate: clampOptStr(projectData.deadline, 40),
        status: 'pending' as const,
        createdAt: serverTimestamp(),
      },
    ];

    await Promise.all(
      defaultMilestones.map((m) =>
        setDoc(doc(db, 'engagements', String(engId), 'milestones', String(m.id)), m),
      ),
    );

    await createNotificationDoc({
      userUid: String(existing.freelancerUid),
      type: 'proposal',
      title: 'Proposal Accepted',
      body: `Your proposal for "${engPayload.projectTitle}" was accepted.`,
      targetPage: 'my-projects',
      targetId: String(engId),
      essential: true,
    });

    const profiles = await fetchPublicProfilesByUids([String(existing.freelancerUid)]);
    const counterpart = profiles.get(String(existing.freelancerUid)) ?? null;
    createdEngagement = {
      id: engId,
      projectId,
      proposalId,
      clientUid: engPayload.clientUid,
      freelancerUid: engPayload.freelancerUid,
      agreedBudget,
      progress: 0,
      status: 'active',
      deadline: engPayload.deadline,
      projectTitle: engPayload.projectTitle,
      projectCategory: engPayload.projectCategory,
      projectDescription: engPayload.projectDescription,
      milestones: defaultMilestones.map((m) => ({
        id: m.id,
        engagementId: engId,
        title: m.title,
        description: m.description,
        amount: m.amount,
        dueDate: m.dueDate,
        status: m.status,
      })),
      counterpart: counterpart
        ? {
            uid: counterpart.uid,
            fullName: counterpart.fullName,
            title: counterpart.title,
            photoUrl: counterpart.photoUrl,
          }
        : null,
    };
  }

  return {
    proposal: {
      id: toInt(existing.id, 1, 1),
      projectId: toInt(existing.projectId, 1, 1),
      freelancerUid: String(existing.freelancerUid ?? ''),
      approach: String(existing.approach ?? ''),
      estimatedDuration: String(existing.estimatedDuration ?? ''),
      proposedBudget: toInt(existing.proposedBudget, 0, 0),
      status: nextStatus,
      createdAt: toIso(existing.createdAt),
    },
    engagement: createdEngagement,
  };
}

// =============================================================================
// Engagements & Milestones
// =============================================================================

async function listEngagementsFirestore(): Promise<EngagementRecord[]> {
  const fbUser = requireCurrentUser();
  let rawDocs: DocumentData[] = [];
  try {
    const [asClient, asFreelancer] = await Promise.all([
      getDocs(query(collection(db, 'engagements'), where('clientUid', '==', fbUser.uid), limit(40))),
      getDocs(
        query(collection(db, 'engagements'), where('freelancerUid', '==', fbUser.uid), limit(40)),
      ),
    ]);
    const byId = new Map<string, DocumentData>();
    for (const d of asClient.docs) byId.set(d.id, d.data());
    for (const d of asFreelancer.docs) byId.set(d.id, d.data());
    rawDocs = Array.from(byId.values());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'engagements');
  }

  const counterpartUids = rawDocs.map((d) =>
    d.clientUid === fbUser.uid ? String(d.freelancerUid) : String(d.clientUid),
  );
  const profiles = await fetchPublicProfilesByUids(counterpartUids);

  const enriched = await Promise.all(
    rawDocs.map(async (d) => {
      const engId = toInt(d.id, 1, 1);
      let milestones: MilestoneRecord[] = [];
      try {
        const mSnap = await getDocs(
          query(collection(db, 'engagements', String(engId), 'milestones'), limit(30)),
        );
        milestones = mSnap.docs
          .map((m) => mapMilestoneDoc(m.data()))
          .sort((a, b) => a.id - b.id);
      } catch {
        milestones = [];
      }
      const cpUid = d.clientUid === fbUser.uid ? String(d.freelancerUid) : String(d.clientUid);
      const cp = profiles.get(cpUid) ?? null;
      return {
        id: engId,
        projectId: toInt(d.projectId, 1, 1),
        proposalId: toOptInt(d.proposalId),
        clientUid: String(d.clientUid ?? ''),
        freelancerUid: String(d.freelancerUid ?? ''),
        agreedBudget: toInt(d.agreedBudget, 0, 0),
        progress: toInt(d.progress, 0, 0),
        status: String(d.status ?? 'active'),
        deadline: d.deadline ? String(d.deadline) : null,
        projectTitle: String(d.projectTitle ?? 'Engagement'),
        projectCategory: String(d.projectCategory ?? ''),
        projectDescription: String(d.projectDescription ?? ''),
        milestones,
        counterpart: cp
          ? {
              uid: cp.uid,
              fullName: cp.fullName,
              title: cp.title,
              photoUrl: cp.photoUrl,
            }
          : null,
      } satisfies EngagementRecord;
    }),
  );

  return enriched.sort((a, b) => b.id - a.id);
}

async function addMilestoneFirestore(
  engagementId: number,
  body: Record<string, unknown>,
): Promise<MilestoneRecord> {
  requireCurrentUser();
  const title = clampStr(body.title, 200, '');
  if (!title) throw createHttpError('Milestone title is required.', 400);
  const id = nextSafeId();
  const payload = {
    id,
    engagementId,
    title,
    description: clampStr(body.description, 2000, ''),
    amount: toInt(body.amount, 0, 0),
    dueDate: clampOptStr(body.dueDate, 40),
    status: 'pending' as const,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'engagements', String(engagementId), 'milestones', String(id)), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `engagements/${engagementId}/milestones/${id}`);
  }
  await recomputeEngagementProgress(engagementId);
  return {
    id,
    engagementId,
    title: payload.title,
    description: payload.description,
    amount: payload.amount,
    dueDate: payload.dueDate,
    status: payload.status,
  };
}

async function recomputeEngagementProgress(engagementId: number): Promise<number> {
  const mSnap = await getDocs(
    query(collection(db, 'engagements', String(engagementId), 'milestones'), limit(30)),
  );
  const list = mSnap.docs.map((d) => mapMilestoneDoc(d.data()));
  const progress = Math.min(100, Math.max(0, Math.round(computeEngagementProgress(list))));
  const status = progress === 100 && list.length > 0 ? 'completed' : 'active';
  try {
    await updateDoc(doc(db, 'engagements', String(engagementId)), {
      progress,
      status,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }
  return progress;
}

async function updateMilestoneStatusFirestore(
  milestoneId: number,
  nextStatus: string,
): Promise<{ milestone: MilestoneRecord; progress: number }> {
  requireCurrentUser();
  if (!isValidMilestoneStatus(nextStatus)) {
    throw createHttpError('Invalid milestone status.', 400);
  }
  // Find milestone inside user's engagements (avoiding broad collectionGroup permission denials)
  const engagements = await listEngagementsFirestore();
  let targetEngagementId: number | null = null;
  let targetMilestone: MilestoneRecord | null = null;
  for (const eng of engagements) {
    const found = eng.milestones.find((m) => m.id === milestoneId);
    if (found) {
      targetEngagementId = eng.id;
      targetMilestone = found;
      break;
    }
  }
  if (!targetEngagementId || !targetMilestone) {
    throw createHttpError('Milestone not found.', 404);
  }

  const ref = doc(db, 'engagements', String(targetEngagementId), 'milestones', String(milestoneId));
  try {
    await updateDoc(ref, { status: nextStatus });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `engagements/${targetEngagementId}/milestones/${milestoneId}`,
    );
  }
  const progress = await recomputeEngagementProgress(targetEngagementId);
  return {
    milestone: { ...targetMilestone, status: nextStatus },
    progress,
  };
}

// =============================================================================
// Tasks
// =============================================================================

async function listTasksFirestore(params?: URLSearchParams): Promise<TaskRecord[]> {
  const fbUser = requireCurrentUser();
  let docs: DocumentData[] = [];
  try {
    const [ownedSnap, assignedSnap] = await Promise.all([
      getDocs(query(collection(db, 'tasks'), where('ownerUid', '==', fbUser.uid), limit(80))),
      getDocs(query(collection(db, 'tasks'), where('assigneeUid', '==', fbUser.uid), limit(40))),
    ]);
    const map = new Map<string, DocumentData>();
    for (const d of ownedSnap.docs) map.set(d.id, d.data());
    for (const d of assignedSnap.docs) map.set(d.id, d.data());
    docs = Array.from(map.values());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'tasks');
  }

  let list = docs.map(mapTaskDoc);
  const status = params?.get('status');
  const projectId = params?.get('projectId') ? Number(params.get('projectId')) : null;
  if (status && status !== 'all') list = list.filter((t) => t.status === status);
  if (projectId) list = list.filter((t) => t.projectId === projectId);
  list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return list;
}

async function createTaskFirestore(body: Record<string, unknown>): Promise<TaskRecord> {
  const fbUser = requireCurrentUser();
  const validation = validateTaskInput(body as Parameters<typeof validateTaskInput>[0]);
  if (!validation.valid) {
    throw createHttpError('Validation failed.', 400, { errors: validation.errors });
  }
  const id = nextSafeId();
  const payload = {
    id,
    ownerUid: fbUser.uid,
    assigneeUid: clampOptStr(body.assigneeUid, 128),
    projectId: toOptInt(body.projectId),
    title: clampStr(body.title, 200, ''),
    description: clampStr(body.description, 4000, ''),
    status: isValidTaskStatus(body.status) ? body.status : 'todo',
    priority: isValidPriority(body.priority) ? body.priority : 'medium',
    dueDate: clampOptStr(body.dueDate, 40),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'tasks', String(id)), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `tasks/${id}`);
  }
  const nowIso = new Date().toISOString();
  return mapTaskDoc({ ...payload, createdAt: nowIso, updatedAt: nowIso });
}

async function updateTaskFirestore(
  taskId: number,
  body: Record<string, unknown>,
): Promise<TaskRecord> {
  const fbUser = requireCurrentUser();
  const ref = doc(db, 'tasks', String(taskId));
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `tasks/${taskId}`);
  }
  if (!snap.exists()) throw createHttpError('Task not found.', 404);
  const existing = snap.data();
  if (existing.ownerUid !== fbUser.uid && existing.assigneeUid !== fbUser.uid) {
    throw createHttpError('Permission denied.', 403);
  }

  const updates = {
    title: body.title !== undefined ? clampStr(body.title, 200, String(existing.title)) : existing.title,
    description:
      body.description !== undefined
        ? clampStr(body.description, 4000, '')
        : existing.description ?? '',
    status: isValidTaskStatus(body.status) ? body.status : existing.status,
    priority: isValidPriority(body.priority) ? body.priority : existing.priority,
    dueDate: body.dueDate !== undefined ? clampOptStr(body.dueDate, 40) : existing.dueDate ?? null,
    projectId: body.projectId !== undefined ? toOptInt(body.projectId) : toOptInt(existing.projectId),
    updatedAt: serverTimestamp(),
  };
  try {
    await updateDoc(ref, updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `tasks/${taskId}`);
  }
  return mapTaskDoc({ ...existing, ...updates, updatedAt: new Date().toISOString() });
}

async function deleteTaskFirestore(taskId: number): Promise<{ deleted: boolean }> {
  requireCurrentUser();
  try {
    await deleteDoc(doc(db, 'tasks', String(taskId)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `tasks/${taskId}`);
  }
  return { deleted: true };
}

// =============================================================================
// Direct Messaging
// =============================================================================

async function listConversationsFirestore(): Promise<ConversationRecord[]> {
  const fbUser = requireCurrentUser();
  let convDocs: DocumentData[] = [];
  try {
    const [aSnap, bSnap] = await Promise.all([
      getDocs(
        query(collection(db, 'conversations'), where('participantAUid', '==', fbUser.uid), limit(40)),
      ),
      getDocs(
        query(collection(db, 'conversations'), where('participantBUid', '==', fbUser.uid), limit(40)),
      ),
    ]);
    const map = new Map<string, DocumentData>();
    for (const d of aSnap.docs) map.set(d.id, d.data());
    for (const d of bSnap.docs) map.set(d.id, d.data());
    convDocs = Array.from(map.values());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'conversations');
  }

  const otherUids = convDocs.map((d) =>
    d.participantAUid === fbUser.uid ? String(d.participantBUid) : String(d.participantAUid),
  );
  const profiles = await fetchPublicProfilesByUids(otherUids);

  const enriched = await Promise.all(
    convDocs.map(async (d) => {
      const convId = toInt(d.id, 1, 1);
      const otherUid =
        d.participantAUid === fbUser.uid ? String(d.participantBUid) : String(d.participantAUid);
      const other = profiles.get(otherUid) ?? null;
      let lastMessage: MessageRecord | null = null;
      let unreadCount = 0;
      try {
        const mSnap = await getDocs(
          query(collection(db, 'conversations', String(convId), 'messages'), limit(40)),
        );
        const msgs = mSnap.docs
          .map((m) => mapMessageDoc(m.data()))
          .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
        lastMessage = msgs.length ? msgs[msgs.length - 1] : null;
        unreadCount = msgs.filter((m) => m.senderUid !== fbUser.uid && !m.readAt).length;
      } catch {
        // Ignore
      }
      return {
        id: convId,
        participantAUid: String(d.participantAUid),
        participantBUid: String(d.participantBUid),
        projectId: toOptInt(d.projectId),
        lastMessageAt: toIso(d.lastMessageAt ?? d.createdAt),
        participant: other
          ? {
              uid: other.uid,
              fullName: other.fullName,
              title: other.title,
              photoUrl: other.photoUrl,
              availability: other.availability,
            }
          : null,
        lastMessage,
        unreadCount,
      } satisfies ConversationRecord;
    }),
  );

  return enriched.sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt));
}

async function listMessagesFirestore(conversationId: number): Promise<MessageRecord[]> {
  const fbUser = requireCurrentUser();
  let msgs: MessageRecord[] = [];
  try {
    const snap = await getDocs(
      query(collection(db, 'conversations', String(conversationId), 'messages'), limit(100)),
    );
    msgs = snap.docs
      .map((d) => mapMessageDoc(d.data()))
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `conversations/${conversationId}/messages`);
  }

  // Mark unread inbound messages as read
  const unread = msgs.filter((m) => m.senderUid !== fbUser.uid && !m.readAt);
  if (unread.length > 0) {
    const batch = writeBatch(db);
    for (const m of unread.slice(0, 25)) {
      batch.update(doc(db, 'conversations', String(conversationId), 'messages', String(m.id)), {
        readAt: serverTimestamp(),
      });
    }
    await batch.commit().catch(() => {});
  }
  return msgs;
}

async function sendMessageFirestore(body: Record<string, unknown>): Promise<MessageRecord> {
  const fbUser = requireCurrentUser();
  const text = clampStr(body.body, 5000, '');
  if (!text) throw createHttpError('Message content cannot be empty.', 400);

  let conversationId = toOptInt(body.conversationId);
  let recipientUid = body.recipientUid ? String(body.recipientUid).trim() : '';

  if (!conversationId) {
    if (!recipientUid || recipientUid === fbUser.uid) {
      throw createHttpError('A valid recipient is required.', 400);
    }
    const existingList = await listConversationsFirestore();
    const existing = existingList.find(
      (c) =>
        (c.participantAUid === fbUser.uid && c.participantBUid === recipientUid) ||
        (c.participantBUid === fbUser.uid && c.participantAUid === recipientUid),
    );
    if (existing) {
      conversationId = existing.id;
    } else {
      conversationId = nextSafeId();
      const [participantAUid, participantBUid] = [fbUser.uid, recipientUid].sort();
      try {
        await setDoc(doc(db, 'conversations', String(conversationId)), {
          id: conversationId,
          participantAUid,
          participantBUid,
          projectId: toOptInt(body.projectId),
          lastMessageAt: serverTimestamp(),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `conversations/${conversationId}`);
      }
    }
  } else if (!recipientUid) {
    const cSnap = await getDoc(doc(db, 'conversations', String(conversationId)));
    if (cSnap.exists()) {
      const cd = cSnap.data();
      recipientUid =
        cd.participantAUid === fbUser.uid ? String(cd.participantBUid) : String(cd.participantAUid);
    }
  }

  const id = nextSafeId();
  const msgPayload = {
    id,
    conversationId,
    senderUid: fbUser.uid,
    body: text,
    attachmentName: clampOptStr(body.attachmentName, 160),
    attachmentUrl: sanitizeSafeHttpUrl(body.attachmentUrl, 1000),
    readAt: null,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(
      doc(db, 'conversations', String(conversationId), 'messages', String(id)),
      msgPayload,
    );
    await updateDoc(doc(db, 'conversations', String(conversationId)), {
      lastMessageAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.CREATE,
      `conversations/${conversationId}/messages/${id}`,
    );
  }

  if (recipientUid) {
    await createNotificationDoc({
      userUid: recipientUid,
      type: 'message',
      title: 'New Message',
      body: text.slice(0, 140),
      targetPage: 'messages',
      targetId: String(conversationId),
      essential: false,
    });
  }

  return mapMessageDoc({ ...msgPayload, createdAt: new Date().toISOString() });
}

// =============================================================================
// Notifications & Saved Items
// =============================================================================

async function listNotificationsFirestore(): Promise<NotificationRecord[]> {
  const fbUser = requireCurrentUser();
  try {
    const snap = await getDocs(
      query(collection(db, 'notifications'), where('userUid', '==', fbUser.uid), limit(60)),
    );
    return snap.docs
      .map((d) => mapNotificationDoc(d.data()))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'notifications');
  }
}

async function markNotificationsReadFirestore(notificationId?: number): Promise<{ ok: boolean }> {
  const fbUser = requireCurrentUser();
  if (notificationId) {
    try {
      await updateDoc(doc(db, 'notifications', String(notificationId)), { read: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
    }
    return { ok: true };
  }
  const snap = await getDocs(
    query(collection(db, 'notifications'), where('userUid', '==', fbUser.uid), limit(50)),
  );
  const unreadDocs = snap.docs.filter((d) => d.data().read !== true);
  if (unreadDocs.length > 0) {
    const batch = writeBatch(db);
    for (const d of unreadDocs.slice(0, 40)) {
      batch.update(d.ref, { read: true });
    }
    await batch.commit();
  }
  return { ok: true };
}

function savedDocId(uid: string, itemType: string, itemId: string): string {
  const safeItemId = itemId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return `${uid}_${itemType}_${safeItemId}`.slice(0, 128);
}

async function listSavedItemsFirestore(): Promise<SavedItemRecord[]> {
  const fbUser = requireCurrentUser();
  let docs: DocumentData[] = [];
  try {
    const snap = await getDocs(
      query(collection(db, 'saved_items'), where('userUid', '==', fbUser.uid), limit(60)),
    );
    docs = snap.docs.map((d) => d.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'saved_items');
  }

  const results = await Promise.all(
    docs.map(async (d) => {
      const itemType = d.itemType === 'freelancer' ? 'freelancer' : 'project';
      const itemId = String(d.itemId ?? '');
      let project: ProjectRecord | null = null;
      let freelancer: SavedItemRecord['freelancer'] = null;
      if (itemType === 'project') {
        const pid = Number(itemId);
        if (Number.isInteger(pid) && pid > 0) {
          project = await getProjectByIdFirestore(pid).catch(() => null);
        }
      } else if (itemId) {
        try {
          const flSnap = await getDoc(doc(db, 'public_profiles', itemId));
          if (flSnap.exists()) {
            const fl = mapPublicProfileDoc(flSnap.data());
            freelancer = {
              uid: fl.uid,
              fullName: fl.fullName,
              title: fl.title,
              photoUrl: fl.photoUrl,
              skills: fl.skills,
              availability: fl.availability,
            };
          }
        } catch {
          freelancer = null;
        }
      }
      return {
        id: toInt(d.id, 1, 1),
        itemType,
        itemId,
        createdAt: toIso(d.createdAt),
        project,
        freelancer,
      } satisfies SavedItemRecord;
    }),
  );

  return results.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

async function toggleSavedItemFirestore(
  itemType: 'project' | 'freelancer',
  itemId: string,
): Promise<{ saved: boolean; item?: SavedItemRecord }> {
  const fbUser = requireCurrentUser();
  const docKey = savedDocId(fbUser.uid, itemType, itemId);
  const ref = doc(db, 'saved_items', docKey);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    try {
      await deleteDoc(ref);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `saved_items/${docKey}`);
    }
    return { saved: false };
  }
  const id = nextSafeId();
  const payload = {
    id,
    userUid: fbUser.uid,
    itemType,
    itemId: clampStr(itemId, 128, ''),
    note: null,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `saved_items/${docKey}`);
  }
  return {
    saved: true,
    item: {
      id,
      itemType,
      itemId: payload.itemId,
      createdAt: new Date().toISOString(),
    },
  };
}

// =============================================================================
// Dashboard & Search
// =============================================================================

async function getDashboardDataFirestore() {
  const fbUser = requireCurrentUser();
  const profile = await syncCurrentUserProfile();
  const [
    userTasks,
    engagements,
    proposalsData,
    savedItems,
    conversations,
    openProjects,
    myProjects,
    freelancers,
    activitySnap,
  ] = await Promise.all([
    listTasksFirestore(),
    listEngagementsFirestore(),
    listUserProposalsFirestore(),
    listSavedItemsFirestore(),
    listConversationsFirestore(),
    listProjectsFirestore(new URLSearchParams({ status: 'open' })),
    listProjectsFirestore(new URLSearchParams({ mine: 'true', status: 'all' })),
    listFreelancersFirestore(new URLSearchParams()),
    getDocs(
      query(collection(db, 'activity_logs'), where('userUid', '==', fbUser.uid), limit(15)),
    ).catch(() => null),
  ]);

  const openTasks = userTasks.filter((t) => t.status !== 'completed');
  const completedTasks = userTasks.filter((t) => t.status === 'completed');
  const activeEngagements = engagements.filter((e) => e.status === 'active');
  const pendingProposals = proposalsData.sent.filter(
    (p) => p.status === 'submitted' || p.status === 'under_review',
  );
  const unreadMessages = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

  const recommendedProjects = openProjects
    .filter((p) => p.clientUid !== fbUser.uid)
    .map((p) => ({
      ...p,
      matchScore: computeSkillMatchRatio(profile.skills, p.skills),
    }))
    .sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0))
    .slice(0, 6);

  const recentActivity = activitySnap
    ? activitySnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: toInt(data.id, 1, 1),
            action: String(data.action ?? ''),
            summary: String(data.summary ?? ''),
            createdAt: toIso(data.createdAt),
          };
        })
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 8)
    : [];

  return {
    stats: {
      activeEngagements: activeEngagements.length,
      publishedProjects: myProjects.length,
      pendingProposals: pendingProposals.length,
      receivedProposals: proposalsData.received.length,
      openTasks: openTasks.length,
      completedTasks: completedTasks.length,
      savedItems: savedItems.length,
      unreadMessages,
    },
    activeEngagements: activeEngagements.slice(0, 6),
    publishedProjects: myProjects.slice(0, 6),
    pendingProposals: pendingProposals.slice(0, 6),
    receivedProposals: proposalsData.received.slice(0, 6),
    tasks: userTasks.slice(0, 10),
    upcomingDeadlines: openTasks
      .filter((t) => Boolean(t.dueDate))
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''))
      .slice(0, 5),
    recentMessages: conversations.slice(0, 5),
    savedItems: savedItems.slice(0, 6),
    recommendedProjects,
    recommendedFreelancers: freelancers.filter((f) => f.uid !== fbUser.uid).slice(0, 6),
    recentActivity,
  };
}

async function searchPlatformFirestore(qRaw: string) {
  const qText = qRaw.trim().toLowerCase();
  const [projects, freelancers, tasks] = await Promise.all([
    listProjectsFirestore(new URLSearchParams({ q: qText, status: 'open' })),
    listFreelancersFirestore(new URLSearchParams({ q: qText })),
    auth.currentUser ? listTasksFirestore() : Promise.resolve([]),
  ]);
  const filteredTasks = qText
    ? tasks.filter(
        (t) =>
          t.title.toLowerCase().includes(qText) || t.description.toLowerCase().includes(qText),
      )
    : tasks;
  return {
    projects: projects.slice(0, 8),
    freelancers: freelancers.slice(0, 8),
    tasks: filteredTasks.slice(0, 8),
  };
}

// =============================================================================
// Workspace Notes
// =============================================================================

async function listNotesFirestore(): Promise<WorkspaceNoteRecord[]> {
  const fbUser = requireCurrentUser();
  try {
    const snap = await getDocs(
      query(collection(db, 'workspace_notes'), where('userUid', '==', fbUser.uid), limit(60)),
    );
    return snap.docs
      .map((d) => mapNoteDoc(d.data()))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'workspace_notes');
  }
}

async function createNoteFirestore(body: Record<string, unknown>): Promise<WorkspaceNoteRecord> {
  const fbUser = requireCurrentUser();
  const title = clampStr(body.title, 200, '');
  if (!title) throw createHttpError('Note title is required.', 400);
  const id = nextSafeId();
  const payload = {
    id,
    userUid: fbUser.uid,
    title,
    content: clampStr(body.content, 10000, ''),
    pinned: Boolean(body.pinned),
    colorTag: clampStr(body.colorTag, 40, 'default') || 'default',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'workspace_notes', String(id)), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `workspace_notes/${id}`);
  }
  return mapNoteDoc({ ...payload, updatedAt: new Date().toISOString() });
}

async function updateNoteFirestore(
  noteId: number,
  body: Record<string, unknown>,
): Promise<WorkspaceNoteRecord> {
  requireCurrentUser();
  const ref = doc(db, 'workspace_notes', String(noteId));
  const snap = await getDoc(ref);
  if (!snap.exists()) throw createHttpError('Note not found.', 404);
  const existing = snap.data();
  const updates = {
    title: body.title !== undefined ? clampStr(body.title, 200, String(existing.title)) : existing.title,
    content:
      body.content !== undefined ? clampStr(body.content, 10000, '') : String(existing.content ?? ''),
    pinned: body.pinned !== undefined ? Boolean(body.pinned) : Boolean(existing.pinned),
    colorTag:
      body.colorTag !== undefined
        ? clampStr(body.colorTag, 40, 'default') || 'default'
        : String(existing.colorTag ?? 'default'),
    updatedAt: serverTimestamp(),
  };
  try {
    await updateDoc(ref, updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `workspace_notes/${noteId}`);
  }
  return mapNoteDoc({ ...existing, ...updates, updatedAt: new Date().toISOString() });
}

async function deleteNoteFirestore(noteId: number): Promise<{ deleted: boolean }> {
  requireCurrentUser();
  try {
    await deleteDoc(doc(db, 'workspace_notes', String(noteId)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `workspace_notes/${noteId}`);
  }
  return { deleted: true };
}

// =============================================================================
// Reports, Privacy Deletion, Support Tickets
// =============================================================================

async function createReportFirestore(params: {
  targetType: 'project' | 'user' | 'support' | 'privacy';
  targetId: string;
  reason: string;
  details?: string;
}) {
  const fbUser = requireCurrentUser();
  const id = nextSafeId();
  const payload = {
    id,
    reporterUid: fbUser.uid,
    targetType: params.targetType,
    targetId: clampStr(params.targetId, 128, fbUser.uid),
    reason: clampStr(params.reason, 300, 'Report'),
    details: clampStr(params.details, 4000, ''),
    status: 'open' as const,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'reports', String(id)), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reports/${id}`);
  }
  return { ...payload, createdAt: new Date().toISOString() };
}

// =============================================================================
// Lens AI Persistent Conversations & Messages (Exported for LensPanel)
// =============================================================================

export async function listLensConversations(): Promise<AiConversationRecord[]> {
  const fbUser = requireCurrentUser();
  try {
    const snap = await getDocs(
      query(collection(db, 'ai_conversations'), where('userUid', '==', fbUser.uid), limit(50)),
    );
    return snap.docs
      .map((d) => mapAiConversationDoc(d.data()))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'ai_conversations');
  }
}

export async function createLensConversation(title: string): Promise<AiConversationRecord> {
  const fbUser = requireCurrentUser();
  const id = nextSafeId();
  const safeTitle = clampStr(title, 160, 'New conversation') || 'New conversation';
  const payload = {
    id,
    userUid: fbUser.uid,
    title: safeTitle,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'ai_conversations', String(id)), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `ai_conversations/${id}`);
  }
  const nowIso = new Date().toISOString();
  return { id, title: safeTitle, createdAt: nowIso, updatedAt: nowIso };
}

export async function renameLensConversation(
  conversationId: number,
  title: string,
): Promise<AiConversationRecord> {
  requireCurrentUser();
  const safeTitle = clampStr(title, 160, '');
  if (!safeTitle) throw createHttpError('Title is required.', 400);
  const ref = doc(db, 'ai_conversations', String(conversationId));
  try {
    await updateDoc(ref, { title: safeTitle, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `ai_conversations/${conversationId}`);
  }
  const nowIso = new Date().toISOString();
  return { id: conversationId, title: safeTitle, createdAt: nowIso, updatedAt: nowIso };
}

export async function deleteLensConversation(conversationId: number): Promise<{ deleted: boolean }> {
  requireCurrentUser();
  const convRef = doc(db, 'ai_conversations', String(conversationId));
  try {
    const msgsSnap = await getDocs(
      query(collection(db, 'ai_conversations', String(conversationId), 'messages'), limit(200)),
    );
    const batch = writeBatch(db);
    for (const m of msgsSnap.docs) {
      batch.delete(m.ref);
    }
    batch.delete(convRef);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `ai_conversations/${conversationId}`);
  }
  return { deleted: true };
}

export async function getLensMessages(conversationId: number): Promise<AiMessageRecord[]> {
  requireCurrentUser();
  try {
    const snap = await getDocs(
      query(collection(db, 'ai_conversations', String(conversationId), 'messages'), limit(120)),
    );
    return snap.docs
      .map((d) => mapAiMessageDoc(d.data()))
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `ai_conversations/${conversationId}/messages`);
  }
}

export async function saveLensMessage(params: {
  conversationId: number;
  role: 'user' | 'model';
  content: string;
  toolCalls?: ToolExecutionTrace[];
}): Promise<AiMessageRecord> {
  requireCurrentUser();
  const id = nextSafeId();
  const safeContent = clampStr(params.content, 40000, '') || '(empty)';
  const safeTools = Array.isArray(params.toolCalls) ? params.toolCalls.slice(0, 30) : [];
  const payload = {
    id,
    conversationId: params.conversationId,
    role: params.role,
    content: safeContent,
    toolCalls: safeTools,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(
      doc(db, 'ai_conversations', String(params.conversationId), 'messages', String(id)),
      payload,
    );
    const convRef = doc(db, 'ai_conversations', String(params.conversationId));
    const convSnap = await getDoc(convRef);
    if (convSnap.exists()) {
      await updateDoc(convRef, {
        title: String(convSnap.data().title ?? 'Conversation'),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.CREATE,
      `ai_conversations/${params.conversationId}/messages/${id}`,
    );
  }
  return {
    id,
    conversationId: params.conversationId,
    role: params.role,
    content: safeContent,
    toolCalls: safeTools,
    createdAt: new Date().toISOString(),
  };
}

export async function getLensWorkspaceSnapshot() {
  const fbUser = auth.currentUser;
  if (!fbUser) return null;
  try {
    const profile = await syncCurrentUserProfile();
    if (profile.preferences.aiUseContext === false) {
      return {
        profile: {
          fullName: profile.fullName,
          accountType: profile.accountType,
          role: profile.role,
          title: profile.title,
          skills: profile.skills.slice(0, 20),
          country: profile.country,
          mode: profile.mode,
          availability: profile.availability,
          preferredLanguage: profile.preferredLanguage,
          aiResponseStyle: profile.preferences.aiResponseStyle,
          aiUseContext: false,
          sleepModeMuteNonEssential: profile.preferences.sleepModeMuteNonEssential,
        },
        workspace: null,
      };
    }

    const [tasks, engagements, myProjects, notifications] = await Promise.all([
      listTasksFirestore().catch(() => []),
      listEngagementsFirestore().catch(() => []),
      listProjectsFirestore(new URLSearchParams({ mine: 'true', status: 'all' })).catch(() => []),
      listNotificationsFirestore().catch(() => []),
    ]);

    const openTasks = tasks.filter((t) => t.status !== 'completed');
    const activeEngagements = engagements.filter((e) => e.status === 'active');

    return {
      profile: {
        fullName: profile.fullName,
        accountType: profile.accountType,
        role: profile.role,
        title: profile.title,
        skills: profile.skills.slice(0, 20),
        country: profile.country,
        mode: profile.mode,
        availability: profile.availability,
        preferredLanguage: profile.preferredLanguage,
        aiResponseStyle: profile.preferences.aiResponseStyle,
        aiUseContext: true,
        sleepModeMuteNonEssential: profile.preferences.sleepModeMuteNonEssential,
      },
      workspace: {
        openTasksCount: openTasks.length,
        activeEngagementsCount: activeEngagements.length,
        publishedProjectsCount: myProjects.length,
        unreadNotificationsCount: notifications.filter((n) => !n.read).length,
        topPendingTasks: openTasks.slice(0, 5).map((t) => ({
          id: t.id,
          title: t.title,
          priority: t.priority,
          dueDate: t.dueDate,
        })),
        activeProjects: activeEngagements.slice(0, 5).map((e) => ({
          engagementId: e.id,
          projectId: e.projectId,
          title: e.projectTitle,
          progress: e.progress,
        })),
      },
    };
  } catch {
    return null;
  }
}

// =============================================================================
// Admin Console
// =============================================================================

async function getAdminOverviewFirestore() {
  if (!isCurrentUserVerifiedAdmin()) {
    throw createHttpError('Administrator access required.', 403);
  }
  const [usersSnap, projectsSnap, proposalsSnap, engSnap, tasksSnap, reportsSnap, catSnap, actSnap] =
    await Promise.all([
      getDocs(query(collection(db, 'users'), limit(100))),
      getDocs(query(collection(db, 'projects'), limit(100))),
      getDocs(query(collection(db, 'proposals'), limit(100))),
      getDocs(query(collection(db, 'engagements'), limit(100))),
      getDocs(query(collection(db, 'tasks'), limit(100))),
      getDocs(query(collection(db, 'reports'), limit(100))),
      getDocs(query(collection(db, 'categories'), limit(50))),
      getDocs(query(collection(db, 'activity_logs'), limit(80))),
    ]);

  const usersList = usersSnap.docs.map((d) => mapUserDoc(d.data()));
  const projectsList = projectsSnap.docs.map((d) => mapProjectDoc(d.data()));
  const reportsList = reportsSnap.docs
    .map((d) => {
      const r = d.data();
      return {
        id: toInt(r.id, 1, 1),
        reporterUid: String(r.reporterUid ?? ''),
        targetType: String(r.targetType ?? 'user'),
        targetId: String(r.targetId ?? ''),
        reason: String(r.reason ?? ''),
        details: String(r.details ?? ''),
        status: String(r.status ?? 'open'),
        createdAt: toIso(r.createdAt),
      };
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const categoriesList = catSnap.empty
    ? DEFAULT_CATEGORIES
    : catSnap.docs.map((d) => mapCategoryDoc(d.data()));

  const activityList = actSnap.docs
    .map((d) => {
      const a = d.data();
      return {
        id: toInt(a.id, 1, 1),
        userUid: String(a.userUid ?? ''),
        action: String(a.action ?? ''),
        entityType: String(a.entityType ?? ''),
        entityId: a.entityId ? String(a.entityId) : null,
        summary: String(a.summary ?? ''),
        createdAt: toIso(a.createdAt),
      };
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  return {
    analytics: {
      totalUsers: usersList.length,
      totalProjects: projectsList.length,
      openProjects: projectsList.filter((p) => p.status === 'open').length,
      totalProposals: proposalsSnap.size,
      totalEngagements: engSnap.size,
      totalTasks: tasksSnap.size,
      openReports: reportsList.filter((r) => r.status === 'open').length,
    },
    users: usersList,
    projects: projectsList,
    reports: reportsList,
    categories: categoriesList,
    activityLogs: activityList,
  };
}

async function adminUpdateUserFirestore(uid: string, patch: Record<string, unknown>) {
  if (!isCurrentUserVerifiedAdmin()) throw createHttpError('Administrator access required.', 403);
  const ref = doc(db, 'users', uid);
  const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.role === 'user' || patch.role === 'admin') updates.role = patch.role;
  if (patch.accountStatus === 'active' || patch.accountStatus === 'suspended') {
    updates.accountStatus = patch.accountStatus;
  }
  await updateDoc(ref, updates);
  const snap = await getDoc(ref);
  return { user: mapUserDoc(snap.data() ?? {}) };
}

async function adminUpdateReportFirestore(reportId: number, status: string) {
  if (!isCurrentUserVerifiedAdmin()) throw createHttpError('Administrator access required.', 403);
  const safeStatus =
    status === 'open' || status === 'reviewed' || status === 'resolved' || status === 'dismissed'
      ? status
      : 'reviewed';
  const ref = doc(db, 'reports', String(reportId));
  await updateDoc(ref, { status: safeStatus });
  const snap = await getDoc(ref);
  return { report: snap.data() };
}

// =============================================================================
// Unified API Router (Called by src/lib/api.ts)
// =============================================================================

function parseJsonBody(options: RequestInit): Record<string, unknown> {
  if (!options.body || typeof options.body !== 'string') return {};
  try {
    const parsed = JSON.parse(options.body);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function handleFirestoreApiRequest<T>(
  rawPath: string,
  options: RequestInit = {},
): Promise<{ handled: boolean; data?: T }> {
  const method = (options.method || 'GET').toUpperCase();
  const [pathname, search = ''] = rawPath.split('?');
  const params = new URLSearchParams(search);
  const body = parseJsonBody(options);

  // Skip server-only routes (Gemini streaming, URL/Vision, billing, ops, emails, health)
  if (
    pathname.startsWith('/api/lens/chat') ||
    pathname === '/api/lens/diagnostics' ||
    pathname.startsWith('/api/url/') ||
    pathname.startsWith('/api/vision/') ||
    pathname.startsWith('/api/billing/') ||
    pathname.startsWith('/api/admin/ops/') ||
    pathname === '/api/admin/emails/test' ||
    pathname === '/api/health' ||
    pathname === '/api/unsubscribe'
  ) {
    return { handled: false };
  }

  // Categories
  if (pathname === '/api/categories' && method === 'GET') {
    const categories = await listCategoriesFirestore(true);
    return { handled: true, data: { categories } as T };
  }

  // Auth & Profile
  if (pathname === '/api/auth/sync' && method === 'POST') {
    const user = await syncCurrentUserProfile({
      email: typeof body.email === 'string' ? body.email : undefined,
      fullName: typeof body.fullName === 'string' ? body.fullName : undefined,
      photoUrl: body.photoUrl !== undefined ? (body.photoUrl as string | null) : undefined,
    });
    return { handled: true, data: { user } as T };
  }

  if (pathname === '/api/profile' && method === 'GET') {
    const user = await getMyUserProfile();
    return { handled: true, data: { user } as T };
  }

  if (pathname === '/api/profile' && method === 'PUT') {
    const user = await updateMyUserProfile(body);
    return { handled: true, data: { user } as T };
  }

  if (pathname === '/api/mode' && method === 'PUT') {
    const user = await setMyMode(body.mode as AppMode);
    return { handled: true, data: { user } as T };
  }

  // Dashboard & Search
  if (pathname === '/api/dashboard' && method === 'GET') {
    const data = await getDashboardDataFirestore();
    return { handled: true, data: data as T };
  }

  if (pathname === '/api/search' && method === 'GET') {
    const data = await searchPlatformFirestore(params.get('q') || '');
    return { handled: true, data: data as T };
  }

  // Projects
  if (pathname === '/api/projects' && method === 'GET') {
    const projects = await listProjectsFirestore(params);
    return { handled: true, data: { projects } as T };
  }
  if (pathname === '/api/projects' && method === 'POST') {
    const project = await createProjectFirestore(body);
    return { handled: true, data: { project } as T };
  }
  const projectMatch = pathname.match(/^\/api\/projects\/(\d+)$/);
  if (projectMatch) {
    const id = Number(projectMatch[1]);
    if (method === 'GET') {
      const project = await getProjectByIdFirestore(id);
      if (!project) throw createHttpError('Project not found.', 404);
      return { handled: true, data: { project } as T };
    }
    if (method === 'PATCH') {
      const project = await updateProjectFirestore(id, body);
      return { handled: true, data: { project } as T };
    }
  }

  // Freelancers
  if (pathname === '/api/freelancers' && method === 'GET') {
    const freelancers = await listFreelancersFirestore(params);
    return { handled: true, data: { freelancers } as T };
  }

  // Proposals
  if (pathname === '/api/proposals' && method === 'GET') {
    const data = await listUserProposalsFirestore();
    return { handled: true, data: data as T };
  }
  if (pathname === '/api/proposals' && method === 'POST') {
    const proposal = await submitProposalFirestore(body);
    return { handled: true, data: { proposal } as T };
  }
  const propMatch = pathname.match(/^\/api\/proposals\/(\d+)$/);
  if (propMatch && method === 'PATCH') {
    const result = await updateProposalStatusFirestore(
      Number(propMatch[1]),
      String(body.status) as ProposalStatus,
    );
    return { handled: true, data: result as T };
  }

  // Engagements & Milestones
  if (pathname === '/api/engagements' && method === 'GET') {
    const engagements = await listEngagementsFirestore();
    return { handled: true, data: { engagements } as T };
  }
  const addMilestoneMatch = pathname.match(/^\/api\/engagements\/(\d+)\/milestones$/);
  if (addMilestoneMatch && method === 'POST') {
    const milestone = await addMilestoneFirestore(Number(addMilestoneMatch[1]), body);
    return { handled: true, data: { milestone } as T };
  }
  const milestoneMatch = pathname.match(/^\/api\/milestones\/(\d+)$/);
  if (milestoneMatch && method === 'PATCH') {
    const result = await updateMilestoneStatusFirestore(
      Number(milestoneMatch[1]),
      String(body.status),
    );
    return { handled: true, data: result as T };
  }

  // Tasks
  if (pathname === '/api/tasks' && method === 'GET') {
    const tasks = await listTasksFirestore(params);
    return { handled: true, data: { tasks } as T };
  }
  if (pathname === '/api/tasks' && method === 'POST') {
    const task = await createTaskFirestore(body);
    return { handled: true, data: { task } as T };
  }
  const taskMatch = pathname.match(/^\/api\/tasks\/(\d+)$/);
  if (taskMatch) {
    const id = Number(taskMatch[1]);
    if (method === 'PATCH') {
      const task = await updateTaskFirestore(id, body);
      return { handled: true, data: { task } as T };
    }
    if (method === 'DELETE') {
      const result = await deleteTaskFirestore(id);
      return { handled: true, data: result as T };
    }
  }

  // Messaging
  if (pathname === '/api/conversations' && method === 'GET') {
    const conversations = await listConversationsFirestore();
    return { handled: true, data: { conversations } as T };
  }
  const convMsgsMatch = pathname.match(/^\/api\/conversations\/(\d+)\/messages$/);
  if (convMsgsMatch && method === 'GET') {
    const messages = await listMessagesFirestore(Number(convMsgsMatch[1]));
    return { handled: true, data: { messages } as T };
  }
  if (pathname === '/api/messages' && method === 'POST') {
    const message = await sendMessageFirestore(body);
    return { handled: true, data: { message } as T };
  }

  // Notifications
  if (pathname === '/api/notifications' && method === 'GET') {
    const notifications = await listNotificationsFirestore();
    return { handled: true, data: { notifications } as T };
  }
  if (pathname === '/api/notifications/read' && method === 'POST') {
    const result = await markNotificationsReadFirestore(
      body.notificationId ? Number(body.notificationId) : undefined,
    );
    return { handled: true, data: result as T };
  }

  // Saved Items
  if (pathname === '/api/saved' && method === 'GET') {
    const items = await listSavedItemsFirestore();
    return { handled: true, data: { items } as T };
  }
  if (pathname === '/api/saved/toggle' && method === 'POST') {
    const itemType = body.itemType === 'freelancer' ? 'freelancer' : 'project';
    const itemId = String(body.itemId ?? '');
    if (!itemId) throw createHttpError('Valid itemId is required.', 400);
    const result = await toggleSavedItemFirestore(itemType, itemId);
    return { handled: true, data: result as T };
  }

  // Workspace Notes
  if (pathname === '/api/notes' && method === 'GET') {
    const notes = await listNotesFirestore();
    return { handled: true, data: { notes } as T };
  }
  if (pathname === '/api/notes' && method === 'POST') {
    const note = await createNoteFirestore(body);
    return { handled: true, data: { note } as T };
  }
  const noteMatch = pathname.match(/^\/api\/notes\/(\d+)$/);
  if (noteMatch) {
    const id = Number(noteMatch[1]);
    if (method === 'PATCH') {
      const note = await updateNoteFirestore(id, body);
      return { handled: true, data: { note } as T };
    }
    if (method === 'DELETE') {
      const result = await deleteNoteFirestore(id);
      return { handled: true, data: result as T };
    }
  }

  // Reports, Privacy, Support
  if (pathname === '/api/reports' && method === 'POST') {
    const report = await createReportFirestore({
      targetType: body.targetType === 'project' ? 'project' : 'user',
      targetId: String(body.targetId ?? ''),
      reason: String(body.reason ?? ''),
      details: typeof body.details === 'string' ? body.details : '',
    });
    return { handled: true, data: { report } as T };
  }

  if (pathname === '/api/privacy/deletion-request' && method === 'POST') {
    const fbUser = requireCurrentUser();
    if (body.confirmed !== true) {
      throw createHttpError(
        'Explicit confirmation is required before submitting a personal data deletion request.',
        400,
      );
    }
    const referenceId = `DEL-${Date.now().toString(36).toUpperCase()}`;
    await createReportFirestore({
      targetType: 'privacy',
      targetId: fbUser.uid,
      reason: `Personal Data Deletion Request (${referenceId})`,
      details: `Email: ${fbUser.email || 'unknown'}\nReason: ${clampStr(body.reason, 800, 'User requested personal data deletion.')}`,
    });
    return {
      handled: true,
      data: {
        referenceId,
        requestId: referenceId,
        status: 'received',
        persisted: true,
        supportEmail: ADMIN_EMAIL,
        submittedAt: new Date().toISOString(),
      } as T,
    };
  }

  if (pathname === '/api/privacy/unsubscribe' && method === 'POST') {
    await updateMyUserProfile({ preferences: { marketingEmails: false } });
    return { handled: true, data: { unsubscribed: true, persisted: true } as T };
  }

  if (pathname === '/api/support/ticket' && method === 'POST') {
    if (!auth.currentUser) {
      return { handled: false };
    }
    const contactEmail = clampStr(body.email ?? auth.currentUser.email, 200, '');
    const subject = clampStr(body.subject, 160, '');
    const message = clampStr(body.message, 3000, '');
    const category = clampStr(body.category, 40, 'general') || 'general';
    if (!contactEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      throw createHttpError('A valid contact email address is required.', 400);
    }
    if (subject.length < 3 || message.length < 10) {
      throw createHttpError('Provide a subject (3+ chars) and message (10+ chars).', 400);
    }
    const ticketId = `SUP-${Date.now().toString(36).toUpperCase()}`;
    await createReportFirestore({
      targetType: 'support',
      targetId: ticketId,
      reason: `[Support:${category}] ${subject}`,
      details: `Contact: ${contactEmail}\nCategory: ${category}\n\n${message}`,
    });
    return {
      handled: true,
      data: {
        ticketId,
        status: 'received',
        persisted: true,
        supportEmail: ADMIN_EMAIL,
        submittedAt: new Date().toISOString(),
      } as T,
    };
  }

  // Lens AI Conversations & Messages
  if (pathname === '/api/lens/conversations' && method === 'GET') {
    const conversations = await listLensConversations();
    return { handled: true, data: { conversations } as T };
  }
  const lensMsgsMatch = pathname.match(/^\/api\/lens\/conversations\/(\d+)\/messages$/);
  if (lensMsgsMatch && method === 'GET') {
    const messages = await getLensMessages(Number(lensMsgsMatch[1]));
    return { handled: true, data: { messages } as T };
  }
  const lensConvMatch = pathname.match(/^\/api\/lens\/conversations\/(\d+)$/);
  if (lensConvMatch) {
    const id = Number(lensConvMatch[1]);
    if (method === 'PATCH') {
      const conversation = await renameLensConversation(id, String(body.title ?? ''));
      return { handled: true, data: { conversation } as T };
    }
    if (method === 'DELETE') {
      const result = await deleteLensConversation(id);
      return { handled: true, data: result as T };
    }
  }

  // Admin
  if (pathname === '/api/admin/overview' && method === 'GET') {
    const data = await getAdminOverviewFirestore();
    return { handled: true, data: data as T };
  }
  const adminUserMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (adminUserMatch && method === 'PATCH') {
    const result = await adminUpdateUserFirestore(decodeURIComponent(adminUserMatch[1]), body);
    return { handled: true, data: result as T };
  }
  const adminReportMatch = pathname.match(/^\/api\/admin\/reports\/(\d+)$/);
  if (adminReportMatch && method === 'PATCH') {
    const result = await adminUpdateReportFirestore(Number(adminReportMatch[1]), String(body.status ?? 'reviewed'));
    return { handled: true, data: result as T };
  }
  if (pathname === '/api/admin/categories' && method === 'POST') {
    const category = await createCategoryFirestore(body);
    return { handled: true, data: { category } as T };
  }

  return { handled: false };
}

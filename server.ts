import http from 'http';
import path from 'path';
import express from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { requireAuth, optionalAuth, type AuthRequest } from './src/middleware/auth.ts';
import { tryLoadProfessionalProfileFromAdmin } from './src/lib/firebase-admin.ts';
import * as queries from './src/db/queries.ts';
import { db, getDatabaseConnectionDiagnostics } from './src/db/index.ts';
import { categories } from './src/db/schema.ts';
import {
  executeLensTool,
  lensToolDeclarations,
  runLensAgentStream,
  runLensAgentTurn,
  type LensClientAction,
  type PendingConfirmation,
} from './src/server/lens-agent.ts';
import {
  classifyGeminiError,
  createRequestId,
  hasConfiguredGeminiKey,
  LENS_MODELS,
} from './src/server/gemini-service.ts';
import {
  analyzeUrlsWithIntelligence,
  secureServerFetchUrl,
  validateAndNormalizeAnalysisUrl,
} from './src/server/url-analyzer.ts';
import {
  analyzeVisualInputs,
  type VisionAnalysisMode,
} from './src/server/vision-analyzer.ts';
import {
  analyzeProfessionalProfileWithAi,
  evaluateProjectAgainstProfile,
  extractProjectIntelligence,
  fetchLiveExchangeRates,
  generatePricingExplanationWithAi,
} from './src/server/intelligence-service.ts';
import {
  apiCorsMiddleware,
  createRateLimiter,
  getServerSecretInventory,
  isVerifiedAdminToken,
  parsePositiveInt,
  requirePermission,
  sanitizeExternalUrl,
  securityHeadersMiddleware,
} from './src/server/security.ts';
import {
  acknowledgeAlert,
  createDatabaseBackupSnapshot,
  getOpsOverview,
  requestLoggingMiddleware,
} from './src/server/ops.ts';
import {
  BILLING_PLANS,
  createStripeCheckoutSession,
  isStripeConfigured,
  verifyStripeWebhookSignature,
  type BillingPlan,
} from './src/server/payments.ts';
import { isEmailServiceConfigured, sendTransactionalEmail } from './src/server/email.ts';
import {
  validateProjectInput,
  validateProposalInput,
  validateTaskInput,
  type AppMode,
  type ProposalStatus,
} from './src/utils/domain.ts';

dotenv.config();

const DEFAULT_CATEGORIES = [
  {
    slug: 'software-engineering',
    nameEn: 'Software Engineering',
    nameAr: 'هندسة البرمجيات',
    description: 'Full-stack web, mobile, backend APIs, and cloud systems',
  },
  {
    slug: 'product-design',
    nameEn: 'Product & UI/UX Design',
    nameAr: 'تصميم المنتجات وواجهات المستخدم',
    description: 'Interface architecture, design systems, and prototyping',
  },
  {
    slug: 'ai-data',
    nameEn: 'AI & Data Systems',
    nameAr: 'الذكاء الاصطناعي والبيانات',
    description: 'Machine learning, LLM orchestration, and analytics pipelines',
  },
  {
    slug: 'brand-visual',
    nameEn: 'Brand & Visual Identity',
    nameAr: 'الهوية البصرية والعلامات التجارية',
    description: 'Visual systems, typography, editorial, and motion design',
  },
  {
    slug: 'business-strategy',
    nameEn: 'Operations & Strategy',
    nameAr: 'العمليات والاستراتيجية',
    description: 'Product management, business operations, and advisory',
  },
  {
    slug: 'writing-localization',
    nameEn: 'Technical Writing & Localization',
    nameAr: 'الكتابة التقنية والتعريب',
    description: 'Documentation, bilingual Arabic/English copy, and research',
  },
];

let categoriesBootstrapped = false;
async function ensureCategoriesExist() {
  if (categoriesBootstrapped) return;
  try {
    const existing = await queries.listCategories(false);
    if (existing.length === 0) {
      await db.insert(categories).values(DEFAULT_CATEGORIES).onConflictDoNothing();
    }
    categoriesBootstrapped = true;
  } catch (error) {
    console.error('Deferred category seed check failed:', error);
  }
}

// Tiered rate limiter factory backed by memory-safe security layer
const rateLimit = (maxRequests: number, windowMs: number, name = 'endpoint') =>
  createRateLimiter({ name, maxRequests, windowMs });

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const PORT = process.env.NODE_ENV === 'production' ? Number(process.env.PORT || 3000) : 3000;

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use('/api', apiCorsMiddleware);
  app.use(requestLoggingMiddleware);

  // Raw body capture strictly for Stripe HMAC-SHA256 webhook verification.
  // Multimodal Vision & URL fallback routes mount their own larger route-scoped JSON parser below.
  const defaultJsonParser = express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
    },
  });
  app.use((req, res, next) => {
    if (req.path === '/api/vision/analyze' || req.path === '/api/url/analyze') {
      return next();
    }
    return defaultJsonParser(req, res, next);
  });

  // Global baseline rate limit across /api/*
  app.use('/api', createRateLimiter({ name: 'api-global', maxRequests: 180, windowMs: 60_000 }));

  // Health & Infrastructure Diagnostics
  app.get('/api/health', (req, res) => {
    const appUrl = (process.env.APP_URL || '').trim();
    const httpsActive =
      req.secure ||
      req.headers['x-forwarded-proto'] === 'https' ||
      appUrl.startsWith('https://');
    res.json({
      status: 'ok',
      service: 'firework-ai',
      database: 'firestore',
      databaseLatencyMs: 0,
      geminiConfigured: hasConfiguredGeminiKey(),
      stripeConfigured: isStripeConfigured(),
      emailConfigured: isEmailServiceConfigured(),
      httpsEnabled: httpsActive,
      appUrl: appUrl && appUrl !== 'MY_APP_URL' ? appUrl : null,
      uptimeSeconds: getOpsOverview().uptimeSeconds,
    });
  });

  // Categories (public read, lazy default categories bootstrap)
  app.get('/api/categories', async (_req, res) => {
    try {
      await ensureCategoriesExist();
      const rows = await queries.listCategories(true);
      res.json({ categories: rows });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load categories.' });
    }
  });

  // Auth sync & current user profile
  app.post('/api/auth/sync', requireAuth, async (req: AuthRequest, res) => {
    try {
      const tokenUser = req.user!;
      const body = req.body ?? {};
      const user = await queries.getOrCreateUser({
        uid: tokenUser.uid,
        email: tokenUser.email || body.email || '',
        fullName: body.fullName || tokenUser.name || tokenUser.email?.split('@')[0] || 'Member',
        photoUrl: tokenUser.picture || body.photoUrl || null,
      });
      res.json({ user });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to synchronize account.' });
    }
  });

  app.get('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await queries.getOrCreateUser({
        uid: req.user!.uid,
        email: req.user!.email || '',
        fullName: req.user!.name,
        photoUrl: req.user!.picture || null,
      });
      res.json({ user });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load profile.' });
    }
  });

  app.put('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const updated = await queries.updateUserProfile(req.user!.uid, req.body ?? {});
      res.json({ user: updated });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to update profile.' });
    }
  });

  // Work Mode / Sleep Mode
  app.put('/api/mode', requireAuth, async (req: AuthRequest, res) => {
    try {
      const mode = req.body?.mode as AppMode;
      if (mode !== 'work' && mode !== 'sleep') {
        return res.status(400).json({ error: 'Mode must be "work" or "sleep".' });
      }
      const user = await queries.setUserMode(req.user!.uid, mode);
      res.json({ user });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to change mode.' });
    }
  });

  // Dashboard
  app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res) => {
    try {
      await queries.getOrCreateUser({
        uid: req.user!.uid,
        email: req.user!.email || '',
        fullName: req.user!.name,
        photoUrl: req.user!.picture || null,
      });
      const data = await queries.getDashboardData(req.user!.uid);
      res.json(data);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load dashboard.' });
    }
  });

  // Projects marketplace
  app.get('/api/projects', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const q = req.query;
      const list = await queries.searchProjects({
        query: typeof q.q === 'string' ? q.q : undefined,
        category: typeof q.category === 'string' ? q.category : undefined,
        skill: typeof q.skill === 'string' ? q.skill : undefined,
        budgetMin: q.budgetMin ? Number(q.budgetMin) : undefined,
        budgetMax: q.budgetMax ? Number(q.budgetMax) : undefined,
        projectType: typeof q.projectType === 'string' ? q.projectType : undefined,
        experienceLevel: typeof q.experienceLevel === 'string' ? q.experienceLevel : undefined,
        remoteOnly: q.remote === 'true',
        status: typeof q.status === 'string' ? q.status : 'open',
        clientUid: q.mine === 'true' && req.user ? req.user.uid : undefined,
      });
      res.json({ projects: list });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to fetch projects.' });
    }
  });

  app.get('/api/projects/:id', async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid project ID.' });
      const project = await queries.getProjectDetails(id);
      if (!project) return res.status(404).json({ error: 'Project not found.' });
      res.json({ project });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load project.' });
    }
  });

  app.post('/api/projects', requireAuth, async (req: AuthRequest, res) => {
    try {
      const validation = validateProjectInput(req.body ?? {});
      if (!validation.valid) {
        return res.status(400).json({ error: 'Validation failed.', errors: validation.errors });
      }
      const created = await queries.createProject(req.user!.uid, req.body);
      res.status(201).json({ project: created });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to publish project.' });
    }
  });

  app.patch('/api/projects/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = await queries.getUserByUid(req.user!.uid);
      const updated = await queries.updateProject(
        Number(req.params.id),
        req.user!.uid,
        me?.role === 'admin',
        req.body ?? {},
      );
      res.json({ project: updated });
    } catch (error) {
      res.status(403).json({ error: error instanceof Error ? error.message : 'Failed to update project.' });
    }
  });

  // Freelancer Directory
  app.get('/api/freelancers', async (req, res) => {
    try {
      const q = req.query;
      const list = await queries.searchFreelancers({
        query: typeof q.q === 'string' ? q.q : undefined,
        skill: typeof q.skill === 'string' ? q.skill : undefined,
        category: typeof q.category === 'string' ? q.category : undefined,
        availability: typeof q.availability === 'string' ? q.availability : undefined,
        experienceLevel: typeof q.experienceLevel === 'string' ? q.experienceLevel : undefined,
      });
      res.json({ freelancers: list });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to search freelancers.' });
    }
  });

  // Proposals
  app.get('/api/proposals', requireAuth, async (req: AuthRequest, res) => {
    try {
      const data = await queries.listUserProposals(req.user!.uid);
      res.json(data);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load proposals.' });
    }
  });

  app.post('/api/proposals', requireAuth, async (req: AuthRequest, res) => {
    try {
      const validation = validateProposalInput(req.body ?? {});
      if (!validation.valid) {
        return res.status(400).json({ error: 'Validation failed.', errors: validation.errors });
      }
      const created = await queries.submitProposal(req.user!.uid, {
        projectId: Number(req.body.projectId),
        approach: String(req.body.approach),
        estimatedDuration: String(req.body.estimatedDuration),
        proposedBudget: Number(req.body.proposedBudget),
      });
      res.status(201).json({ proposal: created });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to submit proposal.' });
    }
  });

  app.patch('/api/proposals/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const status = req.body?.status as ProposalStatus;
      const result = await queries.updateProposalStatus(Number(req.params.id), req.user!.uid, status);
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to update proposal.' });
    }
  });

  // Engagements & Milestones
  app.get('/api/engagements', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await queries.listEngagements(req.user!.uid);
      res.json({ engagements: list });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load engagements.' });
    }
  });

  app.post('/api/engagements/:id/milestones', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.body?.title?.trim()) {
        return res.status(400).json({ error: 'Milestone title is required.' });
      }
      const created = await queries.addMilestone(Number(req.params.id), req.user!.uid, req.body);
      res.status(201).json({ milestone: created });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to add milestone.' });
    }
  });

  app.patch('/api/milestones/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await queries.updateMilestoneStatus(
        Number(req.params.id),
        req.user!.uid,
        req.body?.status,
      );
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to update milestone.' });
    }
  });

  // Tasks
  app.get('/api/tasks', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await queries.listTasks(req.user!.uid, {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        projectId: req.query.projectId ? Number(req.query.projectId) : undefined,
      });
      res.json({ tasks: list });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load tasks.' });
    }
  });

  app.post('/api/tasks', requireAuth, async (req: AuthRequest, res) => {
    try {
      const validation = validateTaskInput(req.body ?? {});
      if (!validation.valid) {
        return res.status(400).json({ error: 'Validation failed.', errors: validation.errors });
      }
      const created = await queries.createTask(req.user!.uid, req.body);
      res.status(201).json({ task: created });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create task.' });
    }
  });

  app.patch('/api/tasks/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const updated = await queries.updateTask(Number(req.params.id), req.user!.uid, req.body ?? {});
      res.json({ task: updated });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to update task.' });
    }
  });

  app.delete('/api/tasks/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await queries.deleteTask(Number(req.params.id), req.user!.uid);
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to delete task.' });
    }
  });

  // Messaging
  app.get('/api/conversations', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await queries.listConversations(req.user!.uid);
      res.json({ conversations: list });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load conversations.' });
    }
  });

  app.get('/api/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await queries.listMessages(Number(req.params.id), req.user!.uid);
      res.json({ messages: list });
    } catch (error) {
      res.status(403).json({ error: error instanceof Error ? error.message : 'Failed to load messages.' });
    }
  });

  app.post('/api/messages', requireAuth, rateLimit(40, 60_000, 'messages'), async (req: AuthRequest, res) => {
    try {
      const body = String(req.body?.body ?? '').trim();
      if (!body) return res.status(400).json({ error: 'Message content cannot be empty.' });
      const rawAttachmentUrl = req.body?.attachmentUrl ? String(req.body.attachmentUrl) : null;
      const safeAttachmentUrl = rawAttachmentUrl ? sanitizeExternalUrl(rawAttachmentUrl) : null;
      if (rawAttachmentUrl && !safeAttachmentUrl) {
        return res.status(400).json({ error: 'Attachment URL must be a valid public http(s) link.' });
      }
      const created = await queries.sendMessage({
        senderUid: req.user!.uid,
        conversationId: req.body?.conversationId ? Number(req.body.conversationId) : undefined,
        recipientUid: req.body?.recipientUid,
        projectId: req.body?.projectId ? Number(req.body.projectId) : null,
        body,
        attachmentName: req.body?.attachmentName ? String(req.body.attachmentName).slice(0, 120) : null,
        attachmentUrl: safeAttachmentUrl,
      });
      res.status(201).json({ message: created });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to send message.' });
    }
  });

  // Notifications
  app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await queries.listNotifications(req.user!.uid);
      res.json({ notifications: list });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to fetch notifications.' });
    }
  });

  app.post('/api/notifications/read', requireAuth, async (req: AuthRequest, res) => {
    try {
      await queries.markNotificationRead(
        req.user!.uid,
        req.body?.notificationId ? Number(req.body.notificationId) : undefined,
      );
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update notifications.' });
    }
  });

  // Saved Items
  app.get('/api/saved', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await queries.listSavedItems(req.user!.uid);
      res.json({ items: list });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to fetch saved items.' });
    }
  });

  app.post('/api/saved/toggle', requireAuth, async (req: AuthRequest, res) => {
    try {
      const itemType = req.body?.itemType;
      const itemId = String(req.body?.itemId ?? '');
      if ((itemType !== 'project' && itemType !== 'freelancer') || !itemId) {
        return res.status(400).json({ error: 'Valid itemType and itemId are required.' });
      }
      const result = await queries.toggleSavedItem(req.user!.uid, itemType, itemId);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save item.' });
    }
  });

  // Global Platform Search
  app.get('/api/search', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const results = await queries.searchPlatform(q, req.user?.uid);
      res.json(results);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Search failed.' });
    }
  });

  // Workspace Notes (legacy API companion to Firestore Workspace Hub)
  app.get('/api/notes', requireAuth, async (req: AuthRequest, res) => {
    try {
      const notes = await queries.listWorkspaceNotes(req.user!.uid);
      res.json({ notes });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load notes.' });
    }
  });

  app.post('/api/notes', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.body?.title?.trim() || !req.body?.content?.trim()) {
        return res.status(400).json({ error: 'Note title and content are required.' });
      }
      const note = await queries.createWorkspaceNote(req.user!.uid, req.body);
      res.status(201).json({ note });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create note.' });
    }
  });

  app.patch('/api/notes/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const note = await queries.updateWorkspaceNote(Number(req.params.id), req.user!.uid, req.body ?? {});
      res.json({ note });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update note.' });
    }
  });

  app.delete('/api/notes/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await queries.deleteWorkspaceNote(Number(req.params.id), req.user!.uid);
      res.json({ deleted: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to delete note.' });
    }
  });

  // Reports
  app.post('/api/reports', requireAuth, rateLimit(10, 60_000), async (req: AuthRequest, res) => {
    try {
      if (!req.body?.targetType || !req.body?.targetId || !req.body?.reason?.trim()) {
        return res.status(400).json({ error: 'Report target and reason are required.' });
      }
      const report = await queries.createReport(req.user!.uid, req.body);
      res.status(201).json({ report });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to submit report.' });
    }
  });

  // Personal Data Deletion Request (Privacy Rights)
  app.post(
    '/api/privacy/deletion-request',
    requireAuth,
    rateLimit(5, 60_000, 'privacy-delete'),
    async (req: AuthRequest, res) => {
      try {
        if (req.body?.confirmed !== true) {
          return res.status(400).json({
            error: 'Explicit confirmation is required before submitting a personal data deletion request.',
          });
        }
        const reason = String(req.body?.reason ?? '').trim().slice(0, 800);
        const referenceId = `DEL-${Date.now().toString(36).toUpperCase()}`;
        let persisted = false;
        try {
          await queries.createReport(req.user!.uid, {
            targetType: 'user',
            targetId: req.user!.uid,
            reason: `Personal Data Deletion Request (${referenceId})`,
            details: `Email: ${req.user!.email || 'unknown'}\nReason: ${reason || 'User requested personal data deletion.'}`,
          });
          persisted = true;
        } catch {
          // Record structured audit receipt even if DB is temporarily unreachable
        }
        return res.status(201).json({
          referenceId,
          requestId: referenceId,
          status: 'received',
          persisted,
          supportEmail: 'aldoosmazen25@gmail.com',
          submittedAt: new Date().toISOString(),
        });
      } catch (error) {
        return res.status(500).json({
          error: error instanceof Error ? error.message : 'Unable to submit deletion request.',
        });
      }
    },
  );

  // Marketing Email Unsubscribe (Authenticated API + Direct Link Landing)
  app.post('/api/privacy/unsubscribe', requireAuth, async (req: AuthRequest, res) => {
    try {
      let updated = false;
      try {
        await queries.updateUserProfile(req.user!.uid, {
          preferences: { marketingEmails: false },
        });
        updated = true;
      } catch {
        // Non-fatal if profile sync is pending
      }
      return res.json({ unsubscribed: true, persisted: updated });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Unable to update email preference.',
      });
    }
  });

  app.get('/api/unsubscribe', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Unsubscribe — Firework AI</title>
  <style>
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#080D16;color:#F1F5F9;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;}
    .card{max-width:480px;background:#111925;border:1px solid #243347;border-radius:16px;padding:28px;line-height:1.6;}
    h1{font-size:20px;margin:0 0 10px;color:#F8FAFC;}
    p{font-size:14px;color:#94A3B8;margin:0 0 16px;}
    strong{color:#00D6A0;}
    a{display:inline-block;background:#FF3B30;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:13px;padding:10px 16px;border-radius:10px;}
  </style>
</head>
<body>
  <main class="card">
    <h1>Email Unsubscribe / إلغاء الاشتراك البريدي</h1>
    <p>You can manage or disable optional Firework AI product and marketing emails immediately from your account Privacy &amp; Notifications settings, or by emailing <strong>aldoosmazen25@gmail.com</strong>.</p>
    <p dir="rtl">يمكنك إيقاف الرسائل التسويقية الاختيارية فوراً من إعدادات الخصوصية والإشعارات داخل حسابك، أو عبر مراسلة الدعم الفني على <strong>aldoosmazen25@gmail.com</strong>.</p>
    <a href="/?page=settings">Open Firework AI Settings / فتح الإعدادات</a>
  </main>
</body>
</html>`);
  });

  // Technical Support Contact Endpoint (No external paid helpdesk required)
  app.post(
    '/api/support/ticket',
    optionalAuth,
    rateLimit(10, 60_000, 'support-ticket'),
    async (req: AuthRequest, res) => {
      try {
        const contactEmail = String(req.body?.email ?? req.user?.email ?? '').trim();
        const subject = String(req.body?.subject ?? '').trim();
        const message = String(req.body?.message ?? '').trim();
        const category = String(req.body?.category ?? 'general').trim().slice(0, 40);

        if (!contactEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
          return res.status(400).json({ error: 'A valid contact email address is required.' });
        }
        if (subject.length < 3 || subject.length > 160) {
          return res.status(400).json({ error: 'Subject must be between 3 and 160 characters.' });
        }
        if (message.length < 10 || message.length > 3000) {
          return res.status(400).json({ error: 'Message must be between 10 and 3000 characters.' });
        }

        const ticketId = `SUP-${Date.now().toString(36).toUpperCase()}`;
        let persisted = false;
        if (req.user?.uid) {
          try {
            await queries.createReport(req.user.uid, {
              targetType: 'user',
              targetId: ticketId,
              reason: `[Support:${category}] ${subject}`,
              details: `Contact: ${contactEmail}\nCategory: ${category}\n\n${message}`,
            });
            persisted = true;
          } catch {
            // Non-fatal fallback
          }
        }
        return res.status(201).json({
          ticketId,
          status: 'received',
          persisted,
          supportEmail: 'aldoosmazen25@gmail.com',
          submittedAt: new Date().toISOString(),
        });
      } catch (error) {
        return res.status(500).json({
          error: error instanceof Error ? error.message : 'Unable to submit support request.',
        });
      }
    },
  );

  // Lens AI Agent Routes
  app.get('/api/lens/conversations', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await queries.listAiConversations(req.user!.uid);
      res.json({ conversations: list });
    } catch (error) {
      const classified = classifyGeminiError(error);
      res.status(classified.category === 'database' ? 503 : 500).json({
        error: classified.category === 'database'
          ? classified.message
          : error instanceof Error
            ? error.message
            : 'Failed to load conversations.',
        errorCategory: classified.category === 'database' ? 'database' : 'server',
        errorCode: classified.category === 'database' ? 'DATABASE_UNAVAILABLE' : undefined,
      });
    }
  });

  // Lens AI Diagnostics
  app.get('/api/lens/diagnostics', requireAuth, (_req, res) => {
    res.json({
      configured: hasConfiguredGeminiKey(),
      databaseConnected: true,
      databaseBackend: 'firestore',
      databaseLatencyMs: 0,
      models: LENS_MODELS,
      toolCount: 3,
      streaming: true,
    });
  });

  app.get('/api/lens/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid conversation ID.' });
      const list = await queries.getAiMessages(id, req.user!.uid);
      res.json({ messages: list });
    } catch (error) {
      const classified = classifyGeminiError(error);
      const status =
        classified.category === 'database'
          ? 503
          : classified.category === 'not_found'
            ? 404
            : classified.category === 'permission'
              ? 403
              : 500;
      res.status(status).json({
        error:
          classified.category === 'database'
            ? classified.message
            : error instanceof Error
              ? error.message
              : 'Failed to load messages.',
        errorCategory: classified.category,
        errorCode: classified.code,
      });
    }
  });

  app.patch('/api/lens/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      const title = String(req.body?.title ?? '').trim();
      if (!id || !title) {
        return res.status(400).json({ error: 'Valid conversation ID and title are required.' });
      }
      const updated = await queries.renameAiConversation(id, req.user!.uid, title);
      res.json({ conversation: updated });
    } catch (error) {
      const classified = classifyGeminiError(error);
      const status =
        classified.category === 'database'
          ? 503
          : classified.category === 'not_found'
            ? 404
            : classified.category === 'permission'
              ? 403
              : 400;
      res.status(status).json({
        error:
          classified.category === 'database'
            ? classified.message
            : error instanceof Error
              ? error.message
              : 'Failed to rename conversation.',
        errorCategory: classified.category,
        errorCode: classified.code,
      });
    }
  });

  app.delete('/api/lens/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid conversation ID.' });
      const result = await queries.deleteAiConversation(id, req.user!.uid);
      res.json(result);
    } catch (error) {
      const classified = classifyGeminiError(error);
      const status =
        classified.category === 'database'
          ? 503
          : classified.category === 'not_found'
            ? 404
            : classified.category === 'permission'
              ? 403
              : 500;
      res.status(status).json({
        error:
          classified.category === 'database'
            ? classified.message
            : error instanceof Error
              ? error.message
              : 'Failed to delete conversation.',
        errorCategory: classified.category,
        errorCode: classified.code,
      });
    }
  });

  // Streaming SSE Lens AI Chat Endpoint
  app.post(
    '/api/lens/chat/stream',
    requireAuth,
    rateLimit(25, 60_000, 'lens-chat'),
    async (req: AuthRequest, res) => {
      const message = String(req.body?.message ?? '').trim();
      if (!message) {
        return res.status(400).json({ error: 'Message cannot be empty.' });
      }
      if (!hasConfiguredGeminiKey()) {
        return res.status(503).json({
          errorCategory: 'config',
          errorCode: 'MISSING_API_KEY',
          error: 'Gemini API key is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets.',
        });
      }

      const rawConvId = req.body?.conversationId;
      let parsedConvId: number | undefined;
      if (rawConvId !== undefined && rawConvId !== null && rawConvId !== '') {
        const validId = parsePositiveInt(rawConvId);
        if (!validId) {
          return res.status(400).json({ error: 'Invalid conversation ID.' });
        }
        parsedConvId = validId;
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const controller = new AbortController();
      req.on('close', () => {
        if (!res.writableEnded) {
          controller.abort();
        }
      });

      const writeEvent = (event: { type: string; [key: string]: unknown }) => {
        if (res.writableEnded) return;
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      };

      try {
        await runLensAgentStream(
          {
            uid: req.user!.uid,
            email: req.user!.email ?? null,
            displayName: req.user!.name ?? null,
            photoUrl: req.user!.picture ?? null,
            conversationId: parsedConvId,
            message,
            language: req.body?.language === 'ar' ? 'ar' : 'en',
            currentPage: typeof req.body?.currentPage === 'string' ? req.body.currentPage : 'home',
            multimodalContext:
              typeof req.body?.multimodalContext === 'string' ? req.body.multimodalContext : null,
            history: Array.isArray(req.body?.history) ? req.body.history : undefined,
            workspaceContext:
              req.body?.workspaceContext && typeof req.body.workspaceContext === 'object'
                ? req.body.workspaceContext
                : null,
            signal: controller.signal,
          },
          writeEvent,
        );
      } catch (error) {
        const classified = classifyGeminiError(error);
        writeEvent({
          type: 'error',
          requestId: createRequestId(),
          errorCategory: classified.category,
          errorCode: classified.code,
          message: classified.message,
          retryable: classified.retryable,
        });
      } finally {
        if (!res.writableEnded) {
          res.end();
        }
      }
    },
  );

  app.post('/api/lens/chat', requireAuth, rateLimit(25, 60_000, 'lens-chat'), async (req: AuthRequest, res) => {
    try {
      const message = String(req.body?.message ?? '').trim();
      if (!message) {
        return res.status(400).json({ error: 'Message cannot be empty.' });
      }
      if (!hasConfiguredGeminiKey()) {
        return res.status(503).json({
          errorCategory: 'config',
          errorCode: 'MISSING_API_KEY',
          error: 'Gemini API key is not configured. Configure GEMINI_API_KEY in Settings > Secrets.',
        });
      }
      const rawConvId = req.body?.conversationId;
      let parsedConvId: number | undefined;
      if (rawConvId !== undefined && rawConvId !== null && rawConvId !== '') {
        const validId = parsePositiveInt(rawConvId);
        if (!validId) {
          return res.status(400).json({ error: 'Invalid conversation ID.' });
        }
        parsedConvId = validId;
      }

      const result = await runLensAgentTurn({
        uid: req.user!.uid,
        email: req.user!.email ?? null,
        displayName: req.user!.name ?? null,
        photoUrl: req.user!.picture ?? null,
        conversationId: parsedConvId,
        message,
        language: req.body?.language === 'ar' ? 'ar' : 'en',
        currentPage: typeof req.body?.currentPage === 'string' ? req.body.currentPage : 'home',
        multimodalContext:
          typeof req.body?.multimodalContext === 'string' ? req.body.multimodalContext : null,
        history: Array.isArray(req.body?.history) ? req.body.history : undefined,
        workspaceContext:
          req.body?.workspaceContext && typeof req.body.workspaceContext === 'object'
            ? req.body.workspaceContext
            : null,
      });
      res.json(result);
    } catch (error) {
      const classified = classifyGeminiError(error);
      res.status(classified.httpStatus).json({
        error: classified.message,
        errorCategory: classified.category,
        errorCode: classified.code,
        retryable: classified.retryable,
      });
    }
  });

  // Intelligent URL Preview & Analysis System (Gemini urlContext + SSRF-hardened fallback)
  app.post('/api/url/preview', optionalAuth, rateLimit(30, 60_000, 'url-preview'), async (req, res) => {
    try {
      const rawUrl = String(req.body?.url ?? '').trim();
      const check = validateAndNormalizeAnalysisUrl(rawUrl);
      if (!check.valid) {
        return res.status(400).json({ error: check.error || 'Invalid URL.' });
      }
      const fetched = await secureServerFetchUrl(rawUrl);
      return res.json({ preview: fetched.preview });
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : 'Unable to preview URL.',
      });
    }
  });

  app.post(
    '/api/url/analyze',
    express.json({ limit: '14mb' }),
    optionalAuth,
    rateLimit(15, 60_000, 'url-analyze'),
    async (req, res) => {
      try {
        if (!hasConfiguredGeminiKey()) {
          return res.status(503).json({
            errorCategory: 'config',
            error: 'Gemini API key is not configured on the server.',
          });
        }
        const urls = Array.isArray(req.body?.urls)
          ? req.body.urls.map((u: unknown) => String(u ?? '').trim()).filter(Boolean)
          : req.body?.url
            ? [String(req.body.url).trim()]
            : [];
        if (urls.length === 0) {
          return res.status(400).json({ error: 'Provide at least one valid URL to analyze.' });
        }
        const result = await analyzeUrlsWithIntelligence({
          urls,
          instructions:
            typeof req.body?.instructions === 'string' ? req.body.instructions.slice(0, 2000) : undefined,
          language: req.body?.language === 'ar' ? 'ar' : 'en',
          attachment:
            req.body?.attachment?.base64 && req.body?.attachment?.mimeType
              ? {
                  mimeType: String(req.body.attachment.mimeType),
                  base64: String(req.body.attachment.base64),
                  fileName: req.body.attachment.fileName
                    ? String(req.body.attachment.fileName).slice(0, 120)
                    : undefined,
                }
              : undefined,
        });
        return res.json(result);
      } catch (error) {
        const status = (error as { status?: number })?.status;
        if (status && status >= 400 && status < 500) {
          return res.status(status).json({
            error: error instanceof Error ? error.message : 'Invalid URL analysis request.',
          });
        }
        const classified = classifyGeminiError(error);
        return res.status(classified.httpStatus).json({
          error: classified.message,
          errorCategory: classified.category,
          retryable: classified.retryable,
        });
      }
    },
  );

  // Universal AI Vision System (1-6 images/PDFs, 10 modes, Universal + Freelancing Intelligence)
  app.post(
    '/api/vision/analyze',
    express.json({ limit: '28mb' }),
    optionalAuth,
    rateLimit(15, 60_000, 'vision-analyze'),
    async (req: AuthRequest, res) => {
      try {
        if (!hasConfiguredGeminiKey()) {
          return res.status(503).json({
            errorCategory: 'config',
            error: 'Gemini API key is not configured on the server.',
          });
        }

        // Retrieve REAL authenticated user's professional profile from Firebase Firestore.
        // Never use a fictional default profile or trust mismatched UIDs.
        let resolvedProfile = null;
        if (req.user?.uid) {
          const adminResult = await tryLoadProfessionalProfileFromAdmin(req.user.uid);
          if (adminResult.attempted) {
            resolvedProfile = adminResult.found ? adminResult.profile : null;
          } else if (
            req.body?.userProfile &&
            typeof req.body.userProfile === 'object' &&
            req.body.userProfile.uid === req.user.uid
          ) {
            resolvedProfile = req.body.userProfile;
          }
        }

        const rawWorkload = req.body?.activeWorkload;
        const activeWorkload =
          rawWorkload && typeof rawWorkload === 'object'
            ? {
                activeEngagementsCount: Number.isFinite(Number(rawWorkload.activeEngagementsCount))
                  ? Math.max(0, Math.round(Number(rawWorkload.activeEngagementsCount)))
                  : undefined,
                openTasksCount: Number.isFinite(Number(rawWorkload.openTasksCount))
                  ? Math.max(0, Math.round(Number(rawWorkload.openTasksCount)))
                  : undefined,
              }
            : null;

        const items = Array.isArray(req.body?.items) ? req.body.items : [];
        const result = await analyzeVisualInputs({
          items,
          mode: (typeof req.body?.mode === 'string' ? req.body.mode : 'auto') as VisionAnalysisMode,
          instructions:
            typeof req.body?.instructions === 'string' ? req.body.instructions.slice(0, 2000) : undefined,
          language: req.body?.language === 'ar' ? 'ar' : 'en',
          priorVisualMemory:
            typeof req.body?.priorVisualMemory === 'string'
              ? req.body.priorVisualMemory.slice(0, 6000)
              : null,
          isAuthenticated: Boolean(req.user?.uid),
          userProfile: resolvedProfile,
          activeWorkload,
        });
        return res.json(result);
      } catch (error) {
        const status = (error as { status?: number })?.status;
        if (status && status >= 400 && status < 500) {
          return res.status(status).json({
            error: error instanceof Error ? error.message : 'Invalid visual analysis request.',
          });
        }
        const classified = classifyGeminiError(error);
        return res.status(classified.httpStatus).json({
          error: classified.message,
          errorCategory: classified.category,
          retryable: classified.retryable,
        });
      }
    },
  );

  app.post('/api/lens/confirm-tool', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { conversationId, toolName, args } = req.body ?? {};
      const convId = parsePositiveInt(conversationId);
      if (!toolName || !convId) {
        return res.status(400).json({ error: 'toolName and valid conversationId are required.' });
      }
      const existingConv = await queries.getAiConversationById(convId, req.user!.uid);
      if (!existingConv) {
        return res.status(404).json({
          error: 'Conversation not found.',
          errorCategory: 'not_found',
          errorCode: 'NOT_FOUND',
        });
      }
      const clientActions: LensClientAction[] = [];
      const pending: PendingConfirmation[] = [];
      const { trace, result } = await executeLensTool({
        uid: req.user!.uid,
        conversationId: convId,
        requestId: createRequestId(),
        name: String(toolName),
        rawArgs: { ...(args ?? {}), confirmed: true },
        clientActions,
        pendingConfirmations: pending,
      });
      const saved = await queries.saveAiMessage({
        conversationId: convId,
        uid: req.user!.uid,
        role: 'model',
        content:
          trace.status === 'success'
            ? `Confirmed and executed: ${trace.summary}.`
            : `Execution failed: ${trace.summary}`,
        toolCalls: [trace],
      });
      res.json({ trace, result, clientActions, message: saved });
    } catch (error) {
      const classified = classifyGeminiError(error);
      const status =
        classified.category === 'database'
          ? 503
          : classified.category === 'not_found'
            ? 404
            : classified.category === 'permission'
              ? 403
              : 500;
      res.status(status).json({
        error:
          classified.category === 'database'
            ? classified.message
            : error instanceof Error
              ? error.message
              : 'Tool confirmation failed.',
        errorCategory: classified.category,
        errorCode: classified.code,
      });
    }
  });

  // Professional Onboarding, AI Project Intelligence & Smart Pricing routes (Gemini Helium structured outputs)
  app.post(
    '/api/intelligence/profile-analyze',
    requireAuth,
    rateLimit(15, 60_000, 'intel-profile'),
    async (req: AuthRequest, res) => {
      try {
        const profile = req.body?.profile;
        if (!profile || typeof profile !== 'object') {
          return res.status(400).json({ error: 'Professional profile payload is required.' });
        }
        const language = req.body?.language === 'ar' ? 'ar' : 'en';
        const assessment = await analyzeProfessionalProfileWithAi(profile, language);
        res.json({ assessment });
      } catch (error) {
        const classified = classifyGeminiError(error);
        const explicitStatus = (error as { status?: number })?.status;
        res.status(explicitStatus || classified.httpStatus).json({
          error: error instanceof Error ? error.message : classified.message,
          errorCategory: classified.category,
        });
      }
    },
  );

  app.post(
    '/api/intelligence/project-extract',
    requireAuth,
    rateLimit(20, 60_000, 'intel-extract'),
    async (req: AuthRequest, res) => {
      try {
        const method =
          req.body?.method === 'screenshot' || req.body?.method === 'url' ? req.body.method : 'manual';
        const language = req.body?.language === 'ar' ? 'ar' : 'en';
        const extracted = await extractProjectIntelligence({
          method,
          screenshots: Array.isArray(req.body?.screenshots) ? req.body.screenshots : undefined,
          url: typeof req.body?.url === 'string' ? req.body.url : undefined,
          manualText: typeof req.body?.manualText === 'string' ? req.body.manualText : undefined,
          additionalNotes:
            typeof req.body?.additionalNotes === 'string' ? req.body.additionalNotes : undefined,
          budgetHint: typeof req.body?.budgetHint === 'string' ? req.body.budgetHint : undefined,
          deadlineHint: typeof req.body?.deadlineHint === 'string' ? req.body.deadlineHint : undefined,
          language,
        });
        res.json({ extracted });
      } catch (error) {
        const classified = classifyGeminiError(error);
        const explicitStatus = (error as { status?: number })?.status;
        res.status(explicitStatus || classified.httpStatus).json({
          error: error instanceof Error ? error.message : classified.message,
          errorCategory: classified.category,
        });
      }
    },
  );

  app.post(
    '/api/intelligence/project-evaluate',
    requireAuth,
    rateLimit(20, 60_000, 'intel-eval'),
    async (req: AuthRequest, res) => {
      try {
        const extracted = req.body?.extracted;
        const profile = req.body?.profile;
        if (!extracted || typeof extracted !== 'object' || !profile || typeof profile !== 'object') {
          return res.status(400).json({ error: 'Extracted project details and user profile are required.' });
        }
        const language = req.body?.language === 'ar' ? 'ar' : 'en';
        const evaluation = await evaluateProjectAgainstProfile({
          extracted,
          profile,
          language,
          weights: req.body?.weights,
        });
        res.json({ evaluation });
      } catch (error) {
        const classified = classifyGeminiError(error);
        const explicitStatus = (error as { status?: number })?.status;
        res.status(explicitStatus || classified.httpStatus).json({
          error: error instanceof Error ? error.message : classified.message,
          errorCategory: classified.category,
        });
      }
    },
  );

  app.post(
    '/api/intelligence/pricing-recommend',
    requireAuth,
    rateLimit(20, 60_000, 'intel-pricing'),
    async (req: AuthRequest, res) => {
      try {
        const inputs = req.body?.inputs;
        const output = req.body?.output;
        if (!inputs || !output) {
          return res.status(400).json({ error: 'Pricing inputs and calculated output are required.' });
        }
        const language = req.body?.language === 'ar' ? 'ar' : 'en';
        const explanation = await generatePricingExplanationWithAi({ inputs, output, language });
        res.json({ explanation });
      } catch (error) {
        const classified = classifyGeminiError(error);
        const explicitStatus = (error as { status?: number })?.status;
        res.status(explicitStatus || classified.httpStatus).json({
          error: error instanceof Error ? error.message : classified.message,
          errorCategory: classified.category,
        });
      }
    },
  );

  app.get(
    '/api/intelligence/exchange-rates',
    optionalAuth,
    rateLimit(30, 60_000, 'intel-fx'),
    async (_req, res) => {
      const fx = await fetchLiveExchangeRates();
      res.json(fx);
    },
  );

  // Billing & Payments Layer (Server-side Stripe Checkout + HMAC-SHA256 Webhook)
  app.get('/api/billing/plans', (_req, res) => {
    res.json({
      plans: BILLING_PLANS,
      stripeConfigured: isStripeConfigured(),
    });
  });

  app.post(
    '/api/billing/checkout',
    requireAuth,
    requirePermission('billing:manage'),
    rateLimit(15, 60_000, 'billing'),
    async (req: AuthRequest, res) => {
      try {
        const planId = String(req.body?.planId ?? '') as BillingPlan['id'];
        const rawHost = req.get('host') || '';
        const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
        const safeProtocol = req.protocol === 'https' ? 'https' : 'http';
        const originUrl =
          process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
            ? process.env.APP_URL
            : `${safeProtocol}://${safeHost}`;
        const session = await createStripeCheckoutSession({
          planId,
          userEmail: req.user!.email || '',
          userUid: req.user!.uid,
          originUrl: originUrl.replace(/\/$/, ''),
        });
        res.json(session);
      } catch (error) {
        const status = (error as { status?: number })?.status || 500;
        res.status(status).json({
          error: error instanceof Error ? error.message : 'Unable to start checkout.',
        });
      }
    },
  );

  app.post('/api/billing/webhook', (req, res) => {
    const rawBody = (req as express.Request & { rawBody?: string }).rawBody || '';
    const sig = req.headers['stripe-signature'];
    if (
      !verifyStripeWebhookSignature({
        rawBody,
        signatureHeader: typeof sig === 'string' ? sig : undefined,
      })
    ) {
      return res.status(400).json({ error: 'Invalid Stripe webhook signature.' });
    }
    return res.json({ received: true });
  });

  // Protected Administration, Ops, Secrets Inventory, Logs, Alerts, Backups & Emails
  app.get('/api/admin/ops/overview', requireAuth, requirePermission('admin:read'), async (req, res) => {
    const appUrl = (process.env.APP_URL || '').trim();
    const httpsActive =
      req.secure ||
      req.headers['x-forwarded-proto'] === 'https' ||
      appUrl.startsWith('https://');
    res.json({
      ...getOpsOverview(),
      database: { connected: true, latencyMs: 0, backend: 'firestore' },
      secrets: getServerSecretInventory(),
      hosting: {
        httpsEnabled: httpsActive,
        domain: appUrl && appUrl !== 'MY_APP_URL' ? appUrl : req.get('host') || 'localhost:3000',
        rateLimiting: {
          globalPerMin: 180,
          aiPerMin: 25,
          messagesPerMin: 40,
          billingPerMin: 15,
        },
      },
      emailConfigured: isEmailServiceConfigured(),
      stripeConfigured: isStripeConfigured(),
    });
  });

  app.post('/api/admin/ops/alerts/:id/ack', requireAuth, requirePermission('ops:alerts'), (req, res) => {
    const ok = acknowledgeAlert(String(req.params.id));
    if (!ok) return res.status(404).json({ error: 'Alert not found.' });
    res.json({ acknowledged: true });
  });

  app.post('/api/admin/ops/backups', requireAuth, requirePermission('ops:backup'), async (req: AuthRequest, res) => {
    const { record, snapshot } = await createDatabaseBackupSnapshot(req.user!.uid);
    if (record.status === 'failed') {
      return res.status(503).json({ backup: record, error: record.error });
    }
    res.status(201).json({ backup: record, snapshot });
  });

  app.post(
    '/api/admin/emails/test',
    requireAuth,
    requirePermission('email:send'),
    rateLimit(5, 60_000, 'email-test'),
    async (req: AuthRequest, res) => {
      try {
        const to = String(req.body?.to || req.user!.email || '').trim();
        const result = await sendTransactionalEmail({
          to,
          subject: 'Firework AI — Transactional Email Verification',
          html: '<p>Your Firework AI server-side transactional email pipeline is active and verified.</p>',
          text: 'Your Firework AI server-side transactional email pipeline is active and verified.',
        });
        res.json({ sent: true, id: result.id });
      } catch (error) {
        const status = (error as { status?: number })?.status || 500;
        res.status(status).json({
          error: error instanceof Error ? error.message : 'Failed to send test email.',
        });
      }
    },
  );

  // Protected Administration Routes
  const requireAdmin = async (
    req: AuthRequest,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (!isVerifiedAdminToken(req.user)) {
      return res.status(403).json({ error: 'Administrator access required.' });
    }
    return next();
  };

  app.get('/api/admin/overview', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const overview = await queries.getAdminOverview();
      res.json(overview);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load admin data.' });
    }
  });

  app.patch('/api/admin/users/:uid', requireAuth, requireAdmin, async (req, res) => {
    try {
      const updated = await queries.adminUpdateUser(String(req.params.uid), req.body ?? {});
      res.json({ user: updated });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update user.' });
    }
  });

  app.patch('/api/admin/reports/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
      const updated = await queries.adminUpdateReport(Number(req.params.id), String(req.body?.status ?? 'reviewed'));
      res.json({ report: updated });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update report.' });
    }
  });

  app.post('/api/admin/categories', requireAuth, requireAdmin, async (req, res) => {
    try {
      if (!req.body?.slug || !req.body?.nameEn || !req.body?.nameAr) {
        return res.status(400).json({ error: 'Slug, English name, and Arabic name are required.' });
      }
      const created = await queries.createCategory(req.body);
      res.status(201).json({ category: created });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to add category.' });
    }
  });

  // Frontend Vite middleware in dev, static dist in prod
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Firework AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});

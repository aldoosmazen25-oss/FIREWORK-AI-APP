import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Clock,
  FileText,
  History,
  ImagePlus,
  Link2,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import {
  deleteProjectAnalysis,
  listProjectAnalyses,
  loadProfessionalProfile,
  saveProjectAnalysis,
} from '../lib/intelligence-store';
import type {
  ExtractedProjectData,
  PricingTransferPayload,
  ProfessionalProfileRecord,
  ProjectEvaluationResult,
  ProjectInputMethod,
  SavedProjectAnalysisRecord,
  ScoringDimensionWeights,
} from '../types/intelligence';
import { DEFAULT_SCORING_WEIGHTS } from '../utils/intelligence';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'application/pdf',
]);
const MAX_SCREENSHOTS = 6;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

interface UploadedShot {
  id: string;
  fileName: string;
  mimeType: string;
  base64: string;
  previewUrl?: string;
}

export function ProjectIntelligenceView() {
  const {
    firebaseUser,
    profile: userProfile,
    language,
    setAuthModalOpen,
    openSmartPricingWithTransfer,
    pushToast,
  } = useApp();

  const isAr = language === 'ar';

  const [proProfile, setProProfile] = useState<ProfessionalProfileRecord | null>(null);
  const [history, setHistory] = useState<SavedProjectAnalysisRecord[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  const [method, setMethod] = useState<ProjectInputMethod>('screenshot');
  const [screenshots, setScreenshots] = useState<UploadedShot[]>([]);
  const [projectUrl, setProjectUrl] = useState('');
  const [manualText, setManualText] = useState('');
  const [budgetHint, setBudgetHint] = useState('');
  const [deadlineHint, setDeadlineHint] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');

  const [extracting, setExtracting] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [extracted, setExtracted] = useState<ExtractedProjectData | null>(null);
  const [evaluation, setEvaluation] = useState<ProjectEvaluationResult | null>(null);
  const [savedAnalysisId, setSavedAnalysisId] = useState<string | null>(null);
  const [weights, setWeights] = useState<ScoringDimensionWeights>(DEFAULT_SCORING_WEIGHTS);
  const [showWeights, setShowWeights] = useState(false);

  const loadWorkspace = useCallback(async () => {
    if (!firebaseUser) return;
    try {
      const [pp, hist] = await Promise.all([
        loadProfessionalProfile(firebaseUser.uid, {
          fullName: userProfile?.fullName || firebaseUser.displayName || '',
          legacySkills: userProfile?.skills || [],
          preferredLanguage: language,
        }),
        listProjectAnalyses(firebaseUser.uid),
      ]);
      setProProfile(pp);
      setHistory(hist);
    } catch {
      // Non-fatal
    }
  }, [firebaseUser, userProfile, language]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const onFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    const next: UploadedShot[] = [...screenshots];
    for (const file of Array.from(fileList)) {
      if (next.length >= MAX_SCREENSHOTS) {
        setErrorMsg(
          isAr
            ? `الحد الأقصى ${MAX_SCREENSHOTS} لقطات شاشة.`
            : `Maximum ${MAX_SCREENSHOTS} screenshots allowed.`,
        );
        break;
      }
      const mime = file.type.toLowerCase();
      if (!ALLOWED_IMAGE_TYPES.has(mime)) {
        setErrorMsg(
          isAr
            ? `نوع الملف غير مدعوم (${file.name}). المسموح: PNG, JPEG, WebP, GIF, PDF.`
            : `Unsupported file type (${file.name}). Allowed: PNG, JPEG, WebP, GIF, PDF.`,
        );
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setErrorMsg(
          isAr
            ? `حجم الملف (${file.name}) يتجاوز الحد الأقصى 8 ميجابايت.`
            : `File (${file.name}) exceeds the 8 MB limit.`,
        );
        continue;
      }
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsDataURL(file);
      });
      next.push({
        id: `shot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fileName: file.name,
        mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime,
        base64,
        previewUrl: mime.startsWith('image/') ? base64 : undefined,
      });
    }
    setScreenshots(next);
  };

  const handleExtract = async () => {
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    setErrorMsg(null);
    setEvaluation(null);
    setSavedAnalysisId(null);
    setExtracting(true);
    try {
      const payload =
        method === 'screenshot'
          ? {
              method,
              screenshots: screenshots.map((s) => ({
                fileName: s.fileName,
                mimeType: s.mimeType,
                base64: s.base64,
              })),
              additionalNotes,
              language,
            }
          : method === 'url'
            ? { method, url: projectUrl.trim(), additionalNotes, language }
            : { method, manualText, budgetHint, deadlineHint, additionalNotes, language };

      const res = await apiRequest<{ extracted: ExtractedProjectData }>(
        '/api/intelligence/project-extract',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      setExtracted(res.extracted);
      if (res.extracted.retrievalStatus === 'blocked') {
        pushToast(
          isAr
            ? 'تعذّر جلب الرابط تلقائياً. يرجى رفع لقطة شاشة أو لصق الوصف.'
            : 'URL was restricted. Please upload a screenshot or paste the description.',
          'warning',
        );
      } else {
        pushToast(
          isAr ? 'تم استخراج تفاصيل المشروع! يمكنك مراجعتها قبل التقييم.' : 'Project details extracted. Review or edit before evaluating.',
          'success',
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to extract project details.');
    } finally {
      setExtracting(false);
    }
  };

  const handleEvaluate = async () => {
    if (!firebaseUser || !extracted) return;
    if (extracted.retrievalStatus === 'blocked') {
      setErrorMsg(
        isAr
          ? 'لا يمكن تقييم رابط محجوب بدون بيانات فعلية. ارفع لقطة شاشة أو أدخل الوصف يدوياً.'
          : 'Cannot evaluate a blocked URL without actual content. Upload a screenshot or paste the brief manually.',
      );
      return;
    }
    setErrorMsg(null);
    setEvaluating(true);
    try {
      const activeProfile =
        proProfile ||
        (await loadProfessionalProfile(firebaseUser.uid, {
          fullName: userProfile?.fullName || firebaseUser.displayName || '',
          legacySkills: userProfile?.skills || [],
        }));
      setProProfile(activeProfile);

      const res = await apiRequest<{ evaluation: ProjectEvaluationResult }>(
        '/api/intelligence/project-evaluate',
        {
          method: 'POST',
          body: JSON.stringify({
            extracted,
            profile: activeProfile,
            language,
            weights,
          }),
        },
      );
      setEvaluation(res.evaluation);
      pushToast(isAr ? 'اكتمل تقييم المشروع بنجاح.' : 'Project suitability evaluation complete.', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Evaluation failed. Please retry.');
    } finally {
      setEvaluating(false);
    }
  };

  const handleSaveAnalysis = async () => {
    if (!firebaseUser || !extracted || !evaluation) return;
    setSaving(true);
    try {
      const saved = await saveProjectAnalysis({
        userUid: firebaseUser.uid,
        inputMethod: method,
        sourceUrls: method === 'url' && projectUrl.trim() ? [projectUrl.trim()] : [],
        sourceFileNames: method === 'screenshot' ? screenshots.map((s) => s.fileName) : [],
        extracted,
        evaluation,
      });
      setSavedAnalysisId(saved.id);
      setHistory((prev) => [saved, ...prev]);
      pushToast(isAr ? 'تم حفظ التحليل في سجل مشاريعك.' : 'Analysis saved to your history.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to save analysis.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSendToPricing = () => {
    if (!extracted || !evaluation) return;
    const avgHours = Math.round(
      (evaluation.workload.minTotalHours + evaluation.workload.maxTotalHours) / 2,
    );
    const transfer: PricingTransferPayload = {
      linkedAnalysisId: savedAnalysisId,
      title: extracted.title,
      serviceCategory: extracted.category,
      scopeSummary: extracted.description.slice(0, 600),
      deliverables: extracted.requiredDeliverables,
      estimatedHours: Math.max(1, avgHours),
      complexity: evaluation.workload.complexityLevel,
      skills: [...extracted.requiredTechnicalSkills, ...extracted.requiredProfessionalSkills].slice(0, 20),
      suggestedStrategy: evaluation.suggestedPricingStrategy,
      pricingModel: extracted.paymentStructure === 'hourly' ? 'hourly' : 'fixed',
    };
    openSmartPricingWithTransfer(transfer);
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      await deleteProjectAnalysis(id);
      setHistory((prev) => prev.filter((item) => item.id !== id));
      if (savedAnalysisId === id) setSavedAnalysisId(null);
      pushToast(isAr ? 'تم حذف التحليل.' : 'Saved analysis deleted.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to delete analysis.', 'error');
    }
  };

  const scoreColor = (score: number) =>
    score >= 70 ? 'text-brand' : score >= 48 ? 'text-warning' : 'text-fire';

  const actionLabel = (action: ProjectEvaluationResult['recommendedAction']) => {
    switch (action) {
      case 'apply':
        return isAr ? 'يُنصح بالتقديم' : 'Consider Applying';
      case 'prepare':
        return isAr ? 'حضّر مهاراتك أولاً' : 'Prepare Before Applying';
      case 'negotiate':
        return isAr ? 'تفاوض على النطاق/الميزانية' : 'Negotiate Scope or Budget';
      case 'avoid':
        return isAr ? 'يُنصح بتجنب الفرصة' : 'Avoid This Opportunity';
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            {isAr ? 'ذكاء المشاريع بالذكاء الاصطناعي' : 'AI Project Intelligence'}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {isAr
              ? 'حلّل أي مشروع عبر لقطة شاشة أو رابط أو نص، وقارنه بملفك المهني الحقيقي قبل التقديم.'
              : 'Evaluate any freelance opportunity via screenshot, URL, or manual brief against your real professional profile.'}
          </p>
        </div>
        {firebaseUser && (
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong"
          >
            <History className="h-3.5 w-3.5" />
            <span>
              {isAr ? `السجل المحفوظ (${history.length})` : `Saved History (${history.length})`}
            </span>
          </button>
        )}
      </header>

      {!firebaseUser && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand-border bg-brand-soft/30 p-4 text-xs text-ink-secondary">
          <span>
            {isAr
              ? 'سجّل الدخول لتحليل المشاريع وحفظها ومقارنتها بملفك المهني الحقيقي.'
              : 'Sign in to analyze projects against your real professional profile and save evaluations.'}
          </span>
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="rounded-md bg-fire px-3.5 py-1.5 font-semibold text-fire-contrast hover:bg-fire-hover"
          >
            {isAr ? 'تسجيل الدخول' : 'Sign In'}
          </button>
        </div>
      )}

      {/* Saved History Drawer */}
      {showHistory && (
        <section className="rounded-lg border border-line bg-panel p-5 space-y-3">
          <h2 className="text-sm font-semibold text-ink">
            {isAr ? 'التحليلات المحفوظة' : 'Saved Project Analyses'}
          </h2>
          {history.length === 0 ? (
            <p className="text-xs text-ink-muted">
              {isAr ? 'لا توجد تحليلات محفوظة بعد.' : 'No saved analyses yet.'}
            </p>
          ) : (
            <div className="divide-y divide-line rounded-md border border-line">
              {history.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setExtracted(item.extracted);
                      setEvaluation(item.evaluation);
                      setSavedAnalysisId(item.id);
                      setMethod(item.inputMethod);
                      setShowHistory(false);
                    }}
                    className="text-start hover:text-brand"
                  >
                    <p className="font-semibold text-ink">{item.extracted.title}</p>
                    <p className="text-ink-muted">
                      {item.evaluation.overallScore}/100 · {item.evaluation.suitabilityTier} ·{' '}
                      {new Date(item.createdAt).toLocaleDateString()}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSaved(item.id)}
                    className="text-ink-muted hover:text-danger"
                    aria-label="Delete saved analysis"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 3 Input Methods */}
      <section className="rounded-lg border border-line bg-panel p-6 space-y-5">
        <div className="grid grid-cols-3 gap-2">
          {[
            { id: 'screenshot' as const, en: 'Screenshot Upload', ar: 'رفع لقطات شاشة', icon: ImagePlus },
            { id: 'url' as const, en: 'Project URL', ar: 'رابط المشروع', icon: Link2 },
            { id: 'manual' as const, en: 'Manual Description', ar: 'وصف يدوي', icon: FileText },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = method === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMethod(tab.id);
                  setErrorMsg(null);
                }}
                className={`flex items-center justify-center gap-2 rounded-md border px-3 py-2.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-brand-border bg-brand-soft text-brand'
                    : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{isAr ? tab.ar : tab.en}</span>
              </button>
            );
          })}
        </div>

        {method === 'screenshot' && (
          <div className="space-y-3">
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed border-line-strong bg-surface p-6 text-center hover:border-brand">
              <Upload className="h-5 w-5 text-brand" />
              <span className="text-xs font-medium text-ink">
                {isAr
                  ? 'اختر 1–6 لقطات شاشة من Upwork أو Freelancer أو أي منصة'
                  : 'Upload 1–6 project screenshots (PNG, JPEG, WebP, GIF, or PDF — max 8 MB each)'}
              </span>
              <input
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                className="sr-only"
                onChange={(e) => void onFilesSelected(e.target.files)}
              />
            </label>
            {screenshots.length > 0 && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {screenshots.map((shot) => (
                  <div key={shot.id} className="relative rounded-md border border-line bg-surface p-2 text-xs">
                    {shot.previewUrl && (
                      <img
                        src={shot.previewUrl}
                        alt={shot.fileName}
                        className="mb-1.5 h-24 w-full rounded object-cover"
                      />
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-ink-secondary">{shot.fileName}</span>
                      <button
                        type="button"
                        onClick={() => setScreenshots((prev) => prev.filter((x) => x.id !== shot.id))}
                        className="text-ink-muted hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {method === 'url' && (
          <div className="space-y-2">
            <input
              type="url"
              value={projectUrl}
              onChange={(e) => setProjectUrl(e.target.value)}
              placeholder="https://www.upwork.com/jobs/... or any public project listing URL"
              className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
            />
            <p className="text-[11px] text-ink-muted">
              {isAr
                ? 'لا نتجاوز صفحات تسجيل الدخول أو CAPTCHA. إن كان الرابط مقيداً، سنخبرك بوضوح لتستخدم لقطة الشاشة أو النص اليدوي.'
                : 'We never bypass login walls or CAPTCHAs. If a page is restricted, you’ll be clearly notified to upload screenshots or paste the brief.'}
            </p>
          </div>
        )}

        {method === 'manual' && (
          <div className="space-y-3">
            <textarea
              rows={5}
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder={
                isAr
                  ? 'الصق وصف المشروع ومتطلبات العميل كاملة هنا...'
                  : 'Paste the full project listing, client requirements, and scope here...'
              }
              className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={budgetHint}
                onChange={(e) => setBudgetHint(e.target.value)}
                placeholder={isAr ? 'الميزانية (اختياري)' : 'Budget hint (optional, e.g., $800–$1,200)'}
                className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
              />
              <input
                type="text"
                value={deadlineHint}
                onChange={(e) => setDeadlineHint(e.target.value)}
                placeholder={isAr ? 'الموعد النهائي (اختياري)' : 'Deadline hint (optional, e.g., 2 weeks)'}
                className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
              />
            </div>
          </div>
        )}

        <input
          type="text"
          value={additionalNotes}
          onChange={(e) => setAdditionalNotes(e.target.value)}
          placeholder={isAr ? 'ملاحظات إضافية (اختياري)...' : 'Additional context or notes (optional)...'}
          className="w-full rounded-md border border-line bg-input px-3.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
        />

        {errorMsg && (
          <div role="alert" className="flex items-center gap-2 rounded-md border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs text-danger">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setShowWeights((v) => !v)}
            className="text-xs font-medium text-ink-secondary hover:text-ink"
          >
            {isAr ? 'تخصيص أوزان التقييم' : 'Configure Scoring Weights'}
          </button>

          <button
            type="button"
            onClick={() => void handleExtract()}
            disabled={extracting || (method === 'screenshot' && screenshots.length === 0)}
            className="inline-flex items-center gap-2 rounded-md bg-brand px-5 py-2.5 text-xs font-semibold text-brand-contrast hover:bg-brand-hover disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {extracting
                ? isAr
                  ? 'جاري استخراج التفاصيل...'
                  : 'Extracting Details...'
                : isAr
                  ? 'استخراج بيانات المشروع'
                  : 'Extract Project Details'}
            </span>
          </button>
        </div>

        {showWeights && (
          <div className="grid grid-cols-2 gap-3 rounded-md border border-line bg-surface p-4 text-xs sm:grid-cols-3">
            {(Object.keys(weights) as Array<keyof ScoringDimensionWeights>).map((key) => (
              <label key={key} className="space-y-1">
                <span className="text-ink-secondary capitalize">{key.replace(/([A-Z])/g, ' $1')} (%)</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={weights[key]}
                  onChange={(e) =>
                    setWeights((prev) => ({
                      ...prev,
                      [key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full rounded border border-line bg-input px-2.5 py-1.5 font-mono text-ink"
                />
              </label>
            ))}
          </div>
        )}
      </section>

      {/* Extracted Project Brief (Editable before evaluation) */}
      {extracted && (
        <section className="rounded-lg border border-line bg-panel p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
            <div>
              <h2 className="text-base font-semibold text-ink">
                {isAr ? 'بيانات المشروع المستخرجة' : 'Extracted Project Brief'}
              </h2>
              <p className="text-xs text-ink-muted">
                {extracted.sourcePlatform} ·{' '}
                {extracted.retrievalNote ||
                  (isAr
                    ? 'يمكنك تعديل الحقول قبل بدء المقارنة مع ملفك المهني.'
                    : 'Review or correct fields before running profile matching.')}
              </p>
            </div>
            {extracted.retrievalStatus !== 'blocked' && (
              <button
                type="button"
                onClick={() => void handleEvaluate()}
                disabled={evaluating}
                className="inline-flex items-center gap-2 rounded-md bg-fire px-4 py-2 text-xs font-semibold text-fire-contrast hover:bg-fire-hover disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {evaluating
                    ? isAr
                      ? 'جاري التقييم...'
                      : 'Evaluating Match...'
                    : isAr
                      ? 'تقييم الملاءمة مع ملفي'
                      : 'Evaluate Against My Profile'}
                </span>
              </button>
            )}
          </div>

          {extracted.retrievalStatus === 'blocked' ? (
            <div className="rounded-md border border-warning/40 bg-warning-soft p-4 text-xs text-warning space-y-2">
              <p className="font-semibold flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                <span>{isAr ? 'الرابط مقيد أو يتطلب تسجيل دخول' : 'URL Access Restricted'}</span>
              </p>
              <p>{extracted.retrievalNote}</p>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setMethod('screenshot')}
                  className="rounded border border-warning/50 px-3 py-1 font-medium"
                >
                  {isAr ? 'رفع لقطة شاشة' : 'Upload Screenshot'}
                </button>
                <button
                  type="button"
                  onClick={() => setMethod('manual')}
                  className="rounded border border-warning/50 px-3 py-1 font-medium"
                >
                  {isAr ? 'لصق الوصف يدوياً' : 'Paste Manually'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs">
                  <span className="text-ink-secondary">{isAr ? 'عنوان المشروع' : 'Project Title'}</span>
                  <input
                    type="text"
                    value={extracted.title}
                    onChange={(e) => setExtracted((p) => (p ? { ...p, title: e.target.value } : p))}
                    className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-ink-secondary">{isAr ? 'الميزانية المعروضة' : 'Stated Budget'}</span>
                  <input
                    type="text"
                    value={extracted.budgetDisplay}
                    onChange={(e) => setExtracted((p) => (p ? { ...p, budgetDisplay: e.target.value } : p))}
                    className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
                <div className="rounded-md border border-line bg-surface p-3 space-y-1">
                  <p className="font-semibold text-brand">{isAr ? 'المهارات المطلوبة' : 'Required Skills'}</p>
                  <p className="text-ink-secondary">
                    {[...extracted.requiredTechnicalSkills, ...extracted.requiredProfessionalSkills].join(', ') || 'Not specified'}
                  </p>
                </div>
                <div className="rounded-md border border-line bg-surface p-3 space-y-1">
                  <p className="font-semibold text-ink">{isAr ? 'المدة والتعقيد' : 'Delivery & Complexity'}</p>
                  <p className="text-ink-secondary">
                    {extracted.deliveryTime} · {extracted.complexity}
                  </p>
                </div>
                <div className="rounded-md border border-line bg-surface p-3 space-y-1">
                  <p className="font-semibold text-fire">{isAr ? 'معلومات ناقصة / غير واضحة' : 'Missing Information'}</p>
                  <p className="text-ink-secondary">
                    {extracted.missingInformation.join(', ') || (isAr ? 'لا يوجد' : 'None noted')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
                <div className="rounded-md border border-brand-border bg-brand-soft/30 p-3 space-y-1">
                  <p className="font-semibold text-brand">{isAr ? 'حقائق مذكورة صراحةً' : 'Explicitly Stated Facts'}</p>
                  <ul className="list-disc ps-4 text-ink-secondary space-y-0.5">
                    {extracted.statedFacts.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-md border border-line bg-surface p-3 space-y-1">
                  <p className="font-semibold text-ink">{isAr ? 'استنتاجات الذكاء الاصطناعي' : 'AI-Inferred Items'}</p>
                  <ul className="list-disc ps-4 text-ink-secondary space-y-0.5">
                    {extracted.aiInferredItems.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Evaluation Results */}
      {evaluation && extracted && (
        <div className="space-y-6">
          {/* Score Hero & Transfer CTA */}
          <section className="rounded-lg border border-line bg-panel p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
              <div className="flex items-center gap-4">
                <div className="flex h-20 w-20 flex-col items-center justify-center rounded-lg border border-line-strong bg-surface">
                  <span className={`font-mono text-3xl font-bold tabular-nums ${scoreColor(evaluation.overallScore)}`}>
                    {evaluation.overallScore}
                  </span>
                  <span className="font-mono text-[10px] text-ink-muted">/100</span>
                </div>
                <div className="space-y-1">
                  <p className={`text-sm font-semibold ${scoreColor(evaluation.overallScore)}`}>
                    {evaluation.suitabilityTier}
                  </p>
                  <p className="text-base font-semibold text-ink">{actionLabel(evaluation.recommendedAction)}</p>
                  <p className="max-w-xl text-xs text-ink-muted">{evaluation.scoreDisclaimer}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveAnalysis()}
                  disabled={saving || Boolean(savedAnalysisId)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>
                    {savedAnalysisId
                      ? isAr
                        ? 'تم الحفظ'
                        : 'Saved'
                      : isAr
                        ? 'حفظ التحليل'
                        : 'Save Analysis'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleSendToPricing}
                  className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-contrast hover:bg-brand-hover"
                >
                  <Calculator className="h-3.5 w-3.5" />
                  <span>{isAr ? 'حساب السعر الموصى به' : 'Calculate Recommended Price'}</span>
                  <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
                </button>
              </div>
            </div>

            {/* 6 Dimension Breakdown */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {evaluation.dimensions.map((dim) => (
                <div key={dim.key} className="rounded-md border border-line bg-surface p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{dim.label}</span>
                    <span className="font-mono text-brand">
                      {dim.score}/100 ({dim.weight}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel">
                    <div
                      className={`h-full ${dim.score >= 70 ? 'bg-brand' : dim.score >= 48 ? 'bg-warning' : 'bg-fire'}`}
                      style={{ width: `${dim.score}%` }}
                    />
                  </div>
                  <p className="text-ink-muted">{dim.rationale}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Strengths, Weaknesses, Skill Match & Risks */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-lg border border-line bg-panel p-5 space-y-4 text-xs">
              <h3 className="text-sm font-semibold text-ink">
                {isAr ? 'مطابقة المهارات ونقاط القوة والضعف' : 'Profile Match, Strengths & Weaknesses'}
              </h3>
              <div>
                <p className="font-semibold text-brand">
                  {isAr ? 'المهارات المتطابقة' : 'Matching Skills'}:{' '}
                  <span className="font-normal text-ink-secondary">
                    {evaluation.matching.matchingSkills.join(', ') || '—'}
                  </span>
                </p>
                <p className="mt-1 font-semibold text-warning">
                  {isAr ? 'تطابق جزئي' : 'Partial Match'}:{' '}
                  <span className="font-normal text-ink-secondary">
                    {evaluation.matching.partiallyMatchingSkills.join(', ') || '—'}
                  </span>
                </p>
                <p className="mt-1 font-semibold text-fire">
                  {isAr ? 'مهارات مفقودة' : 'Missing Skills'}:{' '}
                  <span className="font-normal text-ink-secondary">
                    {evaluation.matching.missingSkills.join(', ') || '—'}
                  </span>
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded border border-brand-border bg-brand-soft/30 p-3">
                  <p className="font-semibold text-brand mb-1">{isAr ? 'نقاط القوة' : 'Strengths'}</p>
                  <ul className="list-disc ps-4 space-y-0.5 text-ink-secondary">
                    {evaluation.strengths.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded border border-fire-border bg-fire-soft/30 p-3">
                  <p className="font-semibold text-fire mb-1">{isAr ? 'نقاط الضعف' : 'Weaknesses'}</p>
                  <ul className="list-disc ps-4 space-y-0.5 text-ink-secondary">
                    {evaluation.weaknesses.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>

            <section className="rounded-lg border border-line bg-panel p-5 space-y-3 text-xs">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <ShieldAlert className="h-4 w-4 text-fire" />
                <span>{isAr ? 'تقييم المخاطر (مؤكدة ومحتملة)' : 'Risk Assessment (Confirmed vs Potential)'}</span>
              </h3>
              {evaluation.risks.length === 0 ? (
                <p className="text-ink-muted">{isAr ? 'لم تُرصد مخاطر بارزة.' : 'No major risks detected.'}</p>
              ) : (
                <div className="space-y-2">
                  {evaluation.risks.map((r, i) => (
                    <div key={`${r.title}-${i}`} className="rounded-md border border-line bg-surface p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink">{r.title}</span>
                        <span className={`font-mono text-[10px] uppercase ${r.severity === 'high' ? 'text-fire' : 'text-warning'}`}>
                          {r.basis} · {r.severity}
                        </span>
                      </div>
                      <p className="text-ink-secondary">{r.explanation}</p>
                      <p className="text-brand">{r.mitigation}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Workload Estimation & Final Recommendation */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-lg border border-line bg-panel p-5 space-y-3 text-xs">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Clock className="h-4 w-4 text-brand" />
                <span>{isAr ? 'تقدير الوقت وحجم العمل' : 'Time & Workload Estimate'}</span>
              </h3>
              <p className="font-mono text-sm font-semibold text-brand">
                {evaluation.workload.minTotalHours}–{evaluation.workload.maxTotalHours}h ·{' '}
                {evaluation.workload.estimatedDurationRange}
              </p>
              <div className="space-y-2">
                {evaluation.workload.stages.map((st, idx) => (
                  <div key={`${st.stage}-${idx}`} className="rounded border border-line bg-surface p-3">
                    <div className="flex items-center justify-between font-semibold text-ink">
                      <span>{st.stage}</span>
                      <span className="font-mono text-ink-muted">
                        {st.minHours}–{st.maxHours}h
                      </span>
                    </div>
                    {st.tasks.length > 0 && (
                      <ul className="mt-1 list-disc ps-4 text-ink-secondary">
                        {st.tasks.map((t) => (
                          <li key={t}>{t}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-lg border border-line bg-panel p-5 space-y-3 text-xs">
              <h3 className="text-sm font-semibold text-ink">
                {isAr ? 'التوصية النهائية والخطوات التالية' : 'Final Recommendation & Budget Check'}
              </h3>
              <div className="rounded-md border border-line bg-surface p-3 space-y-1">
                <p className="font-semibold text-ink">
                  {isAr ? 'تقييم الميزانية: ' : 'Budget Status: '}
                  <span className="text-brand uppercase">{evaluation.budgetAssessment.status}</span>
                </p>
                <p className="text-ink-secondary">{evaluation.budgetAssessment.summary}</p>
                {evaluation.budgetAssessment.impliedHourlyMinUsd !== null && (
                  <p className="font-mono text-[11px] text-ink-muted">
                    Implied rate: ${evaluation.budgetAssessment.impliedHourlyMinUsd}–$
                    {evaluation.budgetAssessment.impliedHourlyMaxUsd}/hr
                  </p>
                )}
              </div>
              <p className="leading-relaxed text-ink">{evaluation.finalRecommendationSummary}</p>
              <ul className="list-disc ps-4 space-y-1 text-ink-secondary">
                {evaluation.nextSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

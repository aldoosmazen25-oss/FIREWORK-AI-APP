import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  Globe,
  ImagePlus,
  Link2,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

import type {
  ImageClassificationResult,
  OpportunityDecisionReport,
} from '../types/opportunity';

export type VisionAnalysisMode =
  | 'auto'
  | 'general'
  | 'deep'
  | 'screenshot'
  | 'document'
  | 'technical'
  | 'ui_ux'
  | 'chart_data'
  | 'educational'
  | 'freelance_project'
  | 'comparison';

export interface UrlPreviewUi {
  url: string;
  normalizedUrl: string;
  domain: string;
  title: string | null;
  description: string | null;
  siteName: string | null;
  image: string | null;
  contentType: string;
  category: string;
  isFreelancePlatform: boolean;
  freelancePlatformName: string | null;
  accessible: boolean;
  statusCode: number | null;
  blockReason: string | null;
  suggestAttachmentUpload: boolean;
}

export interface AnalyzedUrlSourceUi extends UrlPreviewUi {
  retrievalMethod: string;
  extractedHeadingCount: number;
  extractedTableCount: number;
  extractedCharCount: number;
}

export interface StagedVisionFile {
  id: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  base64: string;
  previewUrl: string | null;
}

export interface MultimodalMessageMeta {
  kind: 'url' | 'vision';
  sources?: AnalyzedUrlSourceUi[];
  hasBlockedUrls?: boolean;
  suggestAttachmentUpload?: boolean;
  freelanceModeActive?: boolean;
  visionMode?: string;
  thinkingLevel?: string;
  imageCount?: number;
  classification?: ImageClassificationResult;
  opportunityReport?: OpportunityDecisionReport;
  followUpSuggestions?: string[];
  durationMs?: number;
}

export const VISION_MODE_OPTIONS: Array<{
  id: VisionAnalysisMode;
  en: string;
  ar: string;
}> = [
  { id: 'auto', en: 'Auto Detect', ar: 'تلقائي ذكي' },
  { id: 'general', en: 'General Vision', ar: 'تحليل عام' },
  { id: 'deep', en: 'Deep Analysis', ar: 'تحليل عميق' },
  { id: 'screenshot', en: 'Screenshot', ar: 'لقطة شاشة' },
  { id: 'document', en: 'Document / OCR', ar: 'مستند ونص' },
  { id: 'technical', en: 'Code & Technical', ar: 'تقني وبرمجي' },
  { id: 'ui_ux', en: 'UI / UX Audit', ar: 'تقييم واجهة' },
  { id: 'chart_data', en: 'Chart & Data', ar: 'رسوم وبيانات' },
  { id: 'educational', en: 'Educational', ar: 'تعليمي' },
  { id: 'freelance_project', en: 'Freelance Brief', ar: 'مشروع عمل حر' },
  { id: 'comparison', en: 'Compare Images', ar: 'مقارنة صور' },
];

const ALLOWED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'application/pdf',
]);
const MAX_FILES = 6;
const MAX_SINGLE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

export function validateClientUrl(raw: string): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, error: 'Enter a URL.' };
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'Only http:// and https:// URLs are supported.' };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, error: 'URLs with embedded credentials are not allowed.' };
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal' ||
      host === '::' ||
      host === '::1' ||
      host === '0:0:0:0:0:0:0:1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe8') ||
      host.startsWith('fe9') ||
      host.startsWith('fea') ||
      host.startsWith('feb') ||
      host.startsWith('::ffff:')
    ) {
      return { valid: false, error: 'Local or private network URLs are not allowed.' };
    }
    if (/^(0x[0-9a-f]+|\d+)$/.test(host) || /^[\d.]+$/.test(host)) {
      const octets = host.split('.');
      if (octets.length !== 4 || octets.some((o) => !/^(0|[1-9]\d*)$/.test(o))) {
        return { valid: false, error: 'Local or private network URLs are not allowed.' };
      }
      const [a, b] = octets.map(Number);
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127) ||
        a >= 224
      ) {
        return { valid: false, error: 'Local or private network URLs are not allowed.' };
      }
    } else if (!host.includes('.')) {
      return { valid: false, error: 'Enter a valid public domain URL (e.g., https://example.com).' };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return { valid: false, error: 'Enter a valid website URL (e.g., https://example.com).' };
  }
}

export function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>()]+/gi) ?? [];
  const unique: string[] = [];
  for (const m of matches) {
    const cleaned = m.replace(/[.,;:!?)]+$/, '');
    const check = validateClientUrl(cleaned);
    if (check.valid && check.normalized && !unique.includes(check.normalized)) {
      unique.push(check.normalized);
    }
    if (unique.length >= 5) break;
  }
  return unique;
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.replace(/^data:[^;]+;base64,/, '');
      resolve(base64);
    };
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export async function prepareVisionFiles(
  fileList: FileList | File[],
  existing: StagedVisionFile[],
): Promise<{ added: StagedVisionFile[]; error: string | null }> {
  const incoming = Array.from(fileList);
  if (existing.length + incoming.length > MAX_FILES) {
    return {
      added: [],
      error: `Maximum ${MAX_FILES} files allowed at once (PNG, JPEG, WebP, GIF, or PDF).`,
    };
  }

  let runningBytes = existing.reduce((sum, f) => sum + f.byteSize, 0);
  const added: StagedVisionFile[] = [];

  for (const file of incoming) {
    const mime = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
    if (!ALLOWED_MIMES.has(mime)) {
      return {
        added: [],
        error: `Unsupported file "${file.name}". Use PNG, JPEG, WebP, GIF, or PDF.`,
      };
    }
    if (file.size > MAX_SINGLE_BYTES) {
      return {
        added: [],
        error: `"${file.name}" exceeds the 8 MB per-file limit.`,
      };
    }
    runningBytes += file.size;
    if (runningBytes > MAX_TOTAL_BYTES) {
      return {
        added: [],
        error: 'Total upload size exceeds the 20 MB limit.',
      };
    }

    const base64 = await readFileAsBase64(file);
    const previewUrl = mime.startsWith('image/') ? URL.createObjectURL(file) : null;
    added.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      fileName: file.name,
      mimeType: mime,
      byteSize: file.size,
      base64,
      previewUrl,
    });
  }

  return { added, error: null };
}

interface UrlAnalyzerDrawerProps {
  isAr: boolean;
  busy: boolean;
  urls: string[];
  setUrls: React.Dispatch<React.SetStateAction<string[]>>;
  instructions: string;
  setInstructions: (val: string) => void;
  onAnalyze: (urls: string[], instructions: string) => void;
  onClose: () => void;
  onSwitchToVisionFallback: () => void;
}

export function UrlAnalyzerDrawer({
  isAr,
  busy,
  urls,
  setUrls,
  instructions,
  setInstructions,
  onAnalyze,
  onClose,
  onSwitchToVisionFallback,
}: UrlAnalyzerDrawerProps) {
  const [previews, setPreviews] = useState<Record<string, UrlPreviewUi>>({});
  const [previewLoading, setPreviewLoading] = useState<Record<number, boolean>>({});
  const [validationError, setValidationError] = useState<string | null>(null);

  const fetchPreviewForIndex = async (idx: number, raw: string) => {
    const check = validateClientUrl(raw);
    if (!check.valid || !check.normalized) return;
    setPreviewLoading((p) => ({ ...p, [idx]: true }));
    try {
      const res = await fetch('/api/url/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: check.normalized }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { preview?: UrlPreviewUi };
      if (data.preview) {
        setPreviews((prev) => ({ ...prev, [check.normalized!]: data.preview! }));
      }
    } catch {
      // Non-fatal preview error
    } finally {
      setPreviewLoading((p) => ({ ...p, [idx]: false }));
    }
  };

  const handleSubmit = () => {
    setValidationError(null);
    const cleaned = urls.map((u) => u.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      setValidationError(isAr ? 'أدخل رابطاً واحداً على الأقل.' : 'Enter at least one website URL.');
      return;
    }
    const normalized: string[] = [];
    for (const u of cleaned) {
      const check = validateClientUrl(u);
      if (!check.valid || !check.normalized) {
        setValidationError(check.error || 'Invalid URL.');
        return;
      }
      if (!normalized.includes(check.normalized)) normalized.push(check.normalized);
    }
    onAnalyze(normalized, instructions);
  };

  return (
    <div className="max-h-[46vh] overflow-y-auto fw-touch-scroll border-t border-line bg-panel px-3.5 py-3 sm:px-4 sm:py-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Globe className="h-4 w-4 text-brand shrink-0" />
          <span className="text-xs font-semibold text-ink">
            {isAr ? 'تحليل الروابط الذكي (حتى 5 روابط)' : 'Intelligent URL Analysis (up to 5 URLs)'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={isAr ? 'إغلاق محلل الروابط' : 'Close URL analyzer'}
          className="rounded-lg p-1 text-ink-muted hover:bg-surface-hover hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-2">
        {urls.map((u, idx) => {
          const check = u.trim() ? validateClientUrl(u) : null;
          const preview = check?.normalized ? previews[check.normalized] : undefined;
          return (
            <div key={idx} className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Link2 className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-ink-muted" />
                  <input
                    type="url"
                    value={u}
                    onChange={(e) => {
                      const val = e.target.value;
                      setUrls((prev) => prev.map((item, i) => (i === idx ? val : item)));
                      setValidationError(null);
                    }}
                    onBlur={() => void fetchPreviewForIndex(idx, u)}
                    placeholder={
                      isAr
                        ? 'https://example.com أو رابط مقال، توثيق، PDF، أو مشروع عمل حر...'
                        : 'https://example.com — website, docs, PDF, image, or freelance brief...'
                    }
                    aria-label={isAr ? `الرابط ${idx + 1}` : `URL ${idx + 1}`}
                    className="w-full rounded-md border border-line bg-input py-2.5 sm:py-2 ps-8 pe-3 text-[16px] sm:text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void fetchPreviewForIndex(idx, u)}
                  disabled={!check?.valid || previewLoading[idx]}
                  className="rounded-md border border-line bg-surface px-2.5 py-2 text-[11px] font-medium text-ink-secondary hover:border-brand-border hover:text-ink disabled:opacity-40 whitespace-nowrap"
                >
                  {previewLoading[idx] ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : isAr ? (
                    'معاينة'
                  ) : (
                    'Preview'
                  )}
                </button>
                {urls.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setUrls((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={isAr ? 'حذف الرابط' : 'Remove URL'}
                    className="rounded-md p-2 text-ink-muted hover:bg-surface-hover hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {preview && (
                <div className="flex items-start justify-between gap-3 rounded-md border border-line bg-surface px-3 py-2 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {preview.accessible ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5 text-warning shrink-0" />
                      )}
                      <span className="font-medium text-ink truncate">
                        {preview.title || preview.domain}
                      </span>
                      <span className="text-[10px] uppercase tracking-wide text-ink-muted">
                        · {preview.freelancePlatformName || preview.category.replace('_', ' ')}
                      </span>
                    </div>
                    {preview.description && (
                      <p className="text-[11px] text-ink-secondary line-clamp-2">
                        {preview.description}
                      </p>
                    )}
                    {!preview.accessible && preview.blockReason && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span className="text-[11px] text-warning">{preview.blockReason}</span>
                        <button
                          type="button"
                          onClick={onSwitchToVisionFallback}
                          className="text-[11px] font-medium text-brand underline underline-offset-2"
                        >
                          {isAr ? 'ارفع لقطة شاشة بدلاً من ذلك' : 'Upload screenshot instead'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {urls.length < 5 && (
          <button
            type="button"
            onClick={() => setUrls((prev) => [...prev, ''])}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary hover:border-brand-border hover:text-ink"
          >
            <Plus className="h-3 w-3" />
            <span>{isAr ? 'إضافة رابط آخر للمقارنة' : 'Add URL to compare'}</span>
          </button>
        )}
        <input
          type="text"
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder={
            isAr
              ? 'تعليمات مخصصة (اختياري): لخّص، قارن، استخرج المتطلبات، أو اكتب عرضاً...'
              : 'Custom instructions (optional): summarize, compare, extract specs, draft proposal...'
          }
          aria-label={isAr ? 'تعليمات تحليل الروابط' : 'URL analysis instructions'}
          className="min-w-0 w-full sm:min-w-[200px] sm:flex-1 rounded-md border border-line bg-input px-3 py-2.5 sm:py-1.5 text-[16px] sm:text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
        />
        <button
          type="button"
          onClick={handleSubmit}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3.5 py-1.5 text-xs font-medium text-brand-contrast hover:bg-brand-hover disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
          <span>{isAr ? 'تحليل الرابط' : urls.filter((x) => x.trim()).length > 1 ? 'Analyze URLs' : 'Analyze URL'}</span>
        </button>
      </div>

      {validationError && (
        <p role="alert" className="text-xs text-danger">
          {validationError}
        </p>
      )}
    </div>
  );
}

interface VisionAnalyzerDrawerProps {
  isAr: boolean;
  busy: boolean;
  files: StagedVisionFile[];
  setFiles: React.Dispatch<React.SetStateAction<StagedVisionFile[]>>;
  mode: VisionAnalysisMode;
  setMode: (mode: VisionAnalysisMode) => void;
  instructions: string;
  setInstructions: (val: string) => void;
  onAnalyze: () => void;
  onClose: () => void;
}

export function VisionAnalyzerDrawer({
  isAr,
  busy,
  files,
  setFiles,
  mode,
  setMode,
  instructions,
  setInstructions,
  onAnalyze,
  onClose,
}: VisionAnalyzerDrawerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const handleFilesSelected = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setUploadError(null);
    const result = await prepareVisionFiles(list, files);
    if (result.error) {
      setUploadError(result.error);
      return;
    }
    if (result.added.length > 0) {
      setFiles((prev) => [...prev, ...result.added]);
    }
  };

  const removeFile = (id: string) => {
    setFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  return (
    <div className="max-h-[46vh] overflow-y-auto fw-touch-scroll border-t border-line bg-panel px-3.5 py-3 sm:px-4 sm:py-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Eye className="h-4 w-4 text-brand shrink-0" />
          <span className="text-xs font-semibold text-ink">
            {isAr
              ? 'نظام الرؤية الشامل — صور، لقطات شاشة، ومستندات PDF'
              : 'Universal AI Vision — Images, Screenshots & PDFs'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={isAr ? 'إغلاق نظام الرؤية' : 'Close Vision uploader'}
          className="rounded-lg p-1 text-ink-muted hover:bg-surface-hover hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Dropzone & Picker */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          void handleFilesSelected(e.dataTransfer.files);
        }}
        className={`rounded-md border border-dashed px-3.5 py-3 transition-colors ${
          dragActive
            ? 'border-brand bg-brand-soft'
            : 'border-line bg-surface hover:border-brand-border'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
          className="hidden"
          onChange={(e) => {
            void handleFilesSelected(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-ink-secondary">
            <Upload className="h-4 w-4 text-brand shrink-0" />
            <span>
              {isAr
                ? 'اسحب وأفلت حتى 6 صور أو ملفات PDF (PNG, JPEG, WebP, GIF, PDF — حتى 8MB للملف)'
                : 'Drop up to 6 images or PDFs (PNG, JPEG, WebP, GIF, PDF — max 8 MB each)'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy || files.length >= MAX_FILES}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-input px-3 py-1.5 text-xs font-medium text-ink hover:border-brand-border disabled:opacity-40"
          >
            <ImagePlus className="h-3.5 w-3.5 text-brand" />
            <span>{isAr ? 'اختر ملفات' : 'Choose Files'}</span>
          </button>
        </div>

        {files.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {files.map((file) => (
              <div
                key={file.id}
                className="group relative flex items-center gap-2 rounded-lg border border-line bg-panel p-1.5 pe-7 text-xs max-w-[210px]"
              >
                {file.previewUrl ? (
                  <img
                    src={file.previewUrl}
                    alt={file.fileName}
                    className="h-10 w-10 rounded object-cover border border-line shrink-0"
                  />
                ) : (
                  <div className="flex h-10 w-10 items-center justify-center rounded bg-brand-soft text-brand shrink-0">
                    <FileText className="h-4 w-4" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink text-[11px]">{file.fileName}</p>
                  <p className="text-[10px] text-ink-muted">
                    {Math.max(1, Math.round(file.byteSize / 1024))} KB
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeFile(file.id)}
                  aria-label={`Remove ${file.fileName}`}
                  className="absolute end-1 top-1 rounded p-0.5 text-ink-muted hover:bg-surface-hover hover:text-danger"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Mode Selector + Instructions + Submit */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="lens-vision-mode">
          {isAr ? 'وضع التحليل البصري' : 'Vision analysis mode'}
        </label>
        <select
          id="lens-vision-mode"
          value={mode}
          onChange={(e) => setMode(e.target.value as VisionAnalysisMode)}
          className="rounded-md border border-line bg-input px-2.5 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
        >
          {VISION_MODE_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {isAr ? opt.ar : opt.en}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder={
            isAr
              ? 'اسأل أي سؤال حول الصورة (اختياري): اشرح، استخرج النص، قيّم الواجهة، قارن، أو اكتب عرض مشروع...'
              : 'Ask anything about these visuals (optional): OCR, explain, debug, audit UI, compare, or draft proposal...'
          }
          aria-label={isAr ? 'تعليمات تحليل الصورة' : 'Vision analysis instructions'}
          className="min-w-0 w-full sm:min-w-[200px] sm:flex-1 rounded-md border border-line bg-input px-3 py-2.5 sm:py-1.5 text-[16px] sm:text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
        />

        <button
          type="button"
          onClick={onAnalyze}
          disabled={busy || files.length === 0}
          className="inline-flex items-center gap-1.5 rounded-md bg-fire px-3.5 py-1.5 text-xs font-semibold text-fire-contrast hover:bg-fire-hover disabled:opacity-45"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
          <span>
            {isAr
              ? `تحليل بصري (${files.length})`
              : `Analyze Visual${files.length > 1 ? `s (${files.length})` : ''}`}
          </span>
        </button>
      </div>

      {uploadError && (
        <p role="alert" className="text-xs text-danger">
          {uploadError}
        </p>
      )}
    </div>
  );
}

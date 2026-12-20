import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  Globe,
  History,
  ImagePlus,
  Loader2,
  Maximize2,
  Plus,
  RotateCcw,
  Search,
  Send,
  Square,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import { getFreshIdToken } from '../lib/firebase';
import {
  createLensConversation,
  getLensWorkspaceSnapshot,
  saveLensMessage,
} from '../lib/firestore-data';
import type { AiConversationRecord, AiMessageRecord, PageId } from '../types/app';
import type { ToolExecutionTrace } from '../db/schema';
import { LensSymbol } from './BrandIcons';
import { FrostedBackdrop } from './FrostedBackdrop';
import {
  extractUrlsFromText,
  prepareVisionFiles,
  UrlAnalyzerDrawer,
  VisionAnalyzerDrawer,
  type AnalyzedUrlSourceUi,
  type MultimodalMessageMeta,
  type StagedVisionFile,
  type VisionAnalysisMode,
} from './LensMultimodalDock';
import { loadProfessionalProfileStatus } from '../lib/intelligence-store';
import { OpportunityReportCard } from './OpportunityReportCard';
import type {
  ImageClassificationResult,
  OpportunityDecisionReport,
} from '../types/opportunity';

type LensErrorCategory =
  | 'not_signed_in'
  | 'session_expired'
  | 'profile_missing'
  | 'database_offline'
  | 'permission_denied'
  | 'server_failure';

interface LensErrorNotice {
  category: LensErrorCategory;
  message: string;
}

interface PendingConfirmation {
  toolName: string;
  args: Record<string, unknown>;
  description: string;
}

interface LensPanelProps {
  compact?: boolean;
  onClose?: () => void;
}

function classifyLensClientError(params: {
  status?: number;
  errorCode?: string;
  errorCategory?: string;
  rawMessage?: string;
  isAr: boolean;
}): LensErrorNotice {
  const msg = (params.rawMessage || '').trim();
  const lower = msg.toLowerCase();
  const code = (params.errorCode || '').toLowerCase();
  const cat = (params.errorCategory || '').toLowerCase();

  if (code.includes('missing_auth') || lower.includes('sign in') || lower.includes('not signed in')) {
    return {
      category: 'not_signed_in',
      message: params.isAr
        ? 'يرجى تسجيل الدخول لاستخدام وكيل لينز AI المرتبط بمساحة عملك.'
        : 'Please sign in to use the workspace-connected Lens AI agent.',
    };
  }
  if (
    params.status === 401 ||
    code.includes('token_expired') ||
    code.includes('invalid_token') ||
    lower.includes('expired')
  ) {
    return {
      category: 'session_expired',
      message: params.isAr
        ? 'انتهت صلاحية جلسة المصادقة. أعد تحديث الجلسة أو سجّل الدخول مرة أخرى.'
        : 'Your authentication session expired. Refresh your session or sign in again.',
    };
  }
  if (
    cat === 'database' ||
    code.includes('database') ||
    lower.includes('database') ||
    lower.includes('econnrefused') ||
    lower.includes('connection terminated') ||
    lower.includes('unreachable')
  ) {
    return {
      category: 'database_offline',
      message: params.isAr
        ? 'قاعدة البيانات غير متاحة حالياً. تعذّر تحميل المحادثات أو حفظها حتى تتم استعادة الاتصال بقاعدة البيانات.'
        : 'Database connection is currently unavailable. Conversations cannot be loaded or saved until database connectivity is restored.',
    };
  }
  if (lower.includes('profile not found') || lower.includes('user profile')) {
    return {
      category: 'profile_missing',
      message: params.isAr
        ? 'تعذّر العثور على ملف المستخدم في قاعدة البيانات.'
        : 'User profile record was not found in the database.',
    };
  }
  if (params.status === 403 || cat === 'permission' || lower.includes('permission') || lower.includes('forbidden')) {
    return {
      category: 'permission_denied',
      message: params.isAr
        ? 'ليس لديك صلاحية تنفيذ هذا الإجراء في هذه الجلسة.'
        : 'You do not have permission to perform this action in this session.',
    };
  }
  return {
    category: 'server_failure',
    message:
      msg ||
      (params.isAr
        ? 'تعذّر إكمال طلب لينز AI من الخادم. حاول مرة أخرى.'
        : 'Lens AI server request failed. Please try again.'),
  };
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderInlineMarkdown(line: string, keyPrefix: string): React.ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);
  return tokens.map((tok, i) => {
    const k = `${keyPrefix}-${i}`;
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={k} className="font-semibold text-current">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={k}
          className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[0.85em]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const [, label, href] = linkMatch;
      if (isSafeHttpUrl(href)) {
        return (
          <a
            key={k}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-current/50 underline-offset-2 hover:opacity-80"
          >
            {label}
          </a>
        );
      }
      return <span key={k}>{label}</span>;
    }
    return <React.Fragment key={k}>{tok}</React.Fragment>;
  });
}

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard restriction
    }
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-md border border-line bg-input">
      <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-[11px] text-ink-muted">
        <span className="font-mono uppercase">{lang || 'code'}</span>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-1 text-ink-secondary transition-colors hover:text-ink"
        >
          {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-ink">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderFormattedText(content: string) {
  const segments = content.split(/(```[\s\S]*?```)/g);
  return segments.map((segment, idx) => {
    if (segment.startsWith('```') && segment.endsWith('```')) {
      const firstNewline = segment.indexOf('\n');
      const lang = firstNewline > 3 ? segment.slice(3, firstNewline).trim() : '';
      const code =
        firstNewline > 0
          ? segment.slice(firstNewline + 1, -3)
          : segment.slice(3, -3);
      return <CodeBlock key={`code-${idx}`} code={code} lang={lang} />;
    }

    const lines = segment.split('\n');
    const nodes: React.ReactNode[] = [];
    let lIdx = 0;

    while (lIdx < lines.length) {
      const line = lines[lIdx];
      const trimmed = line.trim();

      // Detect Markdown tables and render inside a horizontally scrollable wrapper
      if (
        trimmed.startsWith('|') &&
        trimmed.endsWith('|') &&
        lIdx + 1 < lines.length &&
        /^\|[\s:|-]+\|$/.test(lines[lIdx + 1].trim())
      ) {
        const parseRow = (rowStr: string) =>
          rowStr
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((cell) => cell.trim());

        const headers = parseRow(trimmed);
        lIdx += 2; // Skip separator row
        const bodyRows: string[][] = [];
        while (lIdx < lines.length && lines[lIdx].trim().startsWith('|') && lines[lIdx].trim().endsWith('|')) {
          bodyRows.push(parseRow(lines[lIdx]));
          lIdx += 1;
        }
        nodes.push(
          <div key={`tbl-${idx}-${lIdx}`} className="my-2.5 overflow-x-auto rounded-md border border-line bg-input">
            <table className="w-full min-w-[360px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-line bg-surface">
                  {headers.map((h, hi) => (
                    <th key={hi} className="px-3 py-2 text-start font-semibold text-ink whitespace-nowrap">
                      {renderInlineMarkdown(h, `th-${idx}-${lIdx}-${hi}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {bodyRows.map((row, ri) => (
                  <tr key={ri}>
                    {row.map((cell, ci) => (
                      <td key={ci} className="px-3 py-2 text-ink-secondary align-top">
                        {renderInlineMarkdown(cell, `td-${idx}-${lIdx}-${ri}-${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }

      if (!trimmed) {
        nodes.push(<div key={`sp-${idx}-${lIdx}`} className="h-1.5" />);
      } else if (trimmed.startsWith('### ')) {
        nodes.push(
          <h4 key={`h4-${idx}-${lIdx}`} className="pt-1 text-[15px] sm:text-sm font-semibold">
            {renderInlineMarkdown(trimmed.slice(4), `h4-${idx}-${lIdx}`)}
          </h4>,
        );
      } else if (trimmed.startsWith('## ')) {
        nodes.push(
          <h3 key={`h3-${idx}-${lIdx}`} className="pt-1.5 text-[16px] sm:text-base font-semibold">
            {renderInlineMarkdown(trimmed.slice(3), `h3-${idx}-${lIdx}`)}
          </h3>,
        );
      } else if (/^[-*•]\s+/.test(trimmed)) {
        nodes.push(
          <div key={`li-${idx}-${lIdx}`} className="flex items-start gap-2 ps-1">
            <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-60" />
            <span className="min-w-0 flex-1 break-words">
              {renderInlineMarkdown(trimmed.replace(/^[-*•]\s+/, ''), `li-${idx}-${lIdx}`)}
            </span>
          </div>,
        );
      } else {
        nodes.push(
          <p key={`p-${idx}-${lIdx}`} className="whitespace-pre-wrap break-words">
            {renderInlineMarkdown(line, `p-${idx}-${lIdx}`)}
          </p>,
        );
      }
      lIdx += 1;
    }

    return (
      <div key={`txt-${idx}`} className="space-y-1.5 leading-relaxed">
        {nodes}
      </div>
    );
  });
}

export function LensPanel({ compact = false, onClose }: LensPanelProps) {
  const {
    firebaseUser,
    authReady,
    activePage,
    setActivePage,
    language,
    t,
    refreshProfile,
    triggerDataRefresh,
    setAuthModalOpen,
    pushToast,
    lensPrefillPrompt,
    clearLensPrefill,
  } = useApp();

  const isAr = language === 'ar';

  const [conversations, setConversations] = useState<AiConversationRecord[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<AiMessageRecord[]>([]);
  const [messageMetaById, setMessageMetaById] = useState<Record<number, MultimodalMessageMeta>>({});
  const [historyFilter, setHistoryFilter] = useState('');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [activeToolName, setActiveToolName] = useState<string | null>(null);
  const [streamingContent, setStreamingContent] = useState('');
  const [streamingTools, setStreamingTools] = useState<ToolExecutionTrace[]>([]);
  const [errorNotice, setErrorNotice] = useState<LensErrorNotice | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [pendingConfirmations, setPendingConfirmations] = useState<PendingConfirmation[]>([]);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [editingConvId, setEditingConvId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  // Multimodal URL Analysis & Universal AI Vision state
  const [activeDock, setActiveDock] = useState<'none' | 'url' | 'vision'>('none');
  const [urlInputs, setUrlInputs] = useState<string[]>(['']);
  const [urlInstructions, setUrlInstructions] = useState('');
  const [urlAnalyzing, setUrlAnalyzing] = useState(false);
  const [visionFiles, setVisionFiles] = useState<StagedVisionFile[]>([]);
  const [visionMode, setVisionMode] = useState<VisionAnalysisMode>('auto');
  const [visionInstructions, setVisionInstructions] = useState('');
  const [visionAnalyzing, setVisionAnalyzing] = useState(false);
  const [multimodalMemory, setMultimodalMemory] = useState<string[]>([]);
  const [threadDragActive, setThreadDragActive] = useState(false);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const skipNextLoadRef = useRef<number | null>(null);

  const detectedComposerUrls = useMemo(() => extractUrlsFromText(input), [input]);
  const combinedMultimodalContext = useMemo(
    () => (multimodalMemory.length > 0 ? multimodalMemory.slice(-3).join('\n\n---\n\n') : null),
    [multimodalMemory],
  );

  const applyClientActions = useCallback(
    async (
      actions: Array<{ type: string; page?: string; mode?: string; scope?: string }> | undefined,
    ) => {
      if (!actions || !actions.length) return;
      for (const act of actions) {
        if (act.type === 'navigate' && act.page) {
          setActivePage(act.page as PageId);
        } else if (act.type === 'mode_changed') {
          if (act.mode === 'work' || act.mode === 'sleep') {
            await apiRequest('/api/mode', {
              method: 'PUT',
              body: JSON.stringify({ mode: act.mode }),
            }).catch(() => {});
          }
          await refreshProfile();
          triggerDataRefresh();
        } else if (act.type === 'data_mutated') {
          if (act.scope === 'profile') await refreshProfile();
          triggerDataRefresh();
        }
      }
    },
    [setActivePage, refreshProfile, triggerDataRefresh],
  );

  const loadConversations = useCallback(async () => {
    if (!authReady) return;
    if (!firebaseUser) {
      setConversations([]);
      return;
    }
    try {
      const res = await apiRequest<{ conversations: AiConversationRecord[] }>(
        '/api/lens/conversations',
      );
      setConversations(res.conversations ?? []);
      setErrorNotice((prev) => (prev?.category === 'database_offline' ? null : prev));
    } catch (err) {
      const typed = err as { status?: number; errorCode?: string; errorCategory?: string; message?: string };
      setErrorNotice(
        classifyLensClientError({
          status: typed.status,
          errorCode: typed.errorCode,
          errorCategory: typed.errorCategory,
          rawMessage: typed.message,
          isAr,
        }),
      );
    }
  }, [authReady, firebaseUser, isAr]);

  const loadMessages = useCallback(
    async (convId: number) => {
      if (!authReady || !firebaseUser) return;
      try {
        const res = await apiRequest<{ messages: AiMessageRecord[] }>(
          `/api/lens/conversations/${convId}/messages`,
        );
        setMessages(res.messages ?? []);
      } catch (err) {
        const typed = err as { status?: number; errorCode?: string; errorCategory?: string; message?: string };
        setErrorNotice(
          classifyLensClientError({
            status: typed.status,
            errorCode: typed.errorCode,
            errorCategory: typed.errorCategory,
            rawMessage: typed.message,
            isAr,
          }),
        );
      }
    },
    [authReady, firebaseUser, isAr],
  );

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (selectedConvId) {
      if (skipNextLoadRef.current === selectedConvId) {
        skipNextLoadRef.current = null;
        return;
      }
      loadMessages(selectedConvId);
    } else {
      setMessages([]);
    }
  }, [selectedConvId, loadMessages]);

  useEffect(() => {
    if (lensPrefillPrompt) {
      setInput(lensPrefillPrompt);
      clearLensPrefill();
      textareaRef.current?.focus();
    }
  }, [lensPrefillPrompt, clearLensPrefill]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, sending, streamingContent, streamingTools]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [input]);

  const handleRenameConversation = async (convId: number) => {
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      setEditingConvId(null);
      return;
    }
    try {
      await apiRequest(`/api/lens/conversations/${convId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: trimmed }),
      });
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, title: trimmed } : c)),
      );
      setEditingConvId(null);
      pushToast(isAr ? 'تمت إعادة تسمية المحادثة.' : 'Conversation renamed.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Rename failed.', 'error');
    }
  };

  const handleDeleteConversation = async (convId: number) => {
    try {
      await apiRequest(`/api/lens/conversations/${convId}`, { method: 'DELETE' });
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      if (selectedConvId === convId) {
        setSelectedConvId(null);
        setMessages([]);
        setPendingConfirmations([]);
      }
      pushToast(isAr ? 'تم حذف المحادثة.' : 'Conversation deleted.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const handleAnalyzeUrls = async (targetUrls: string[], customInstructions: string) => {
    if (urlAnalyzing || sending || visionAnalyzing) return;
    setErrorNotice(null);
    setUrlAnalyzing(true);
    setActiveDock('none');

    const userMsgId = Date.now();
    const userSummary = [
      isAr ? `تحليل الرابط:` : `Analyze URL${targetUrls.length > 1 ? 's' : ''}:`,
      ...targetUrls,
      customInstructions.trim()
        ? `${isAr ? 'التعليمات:' : 'Instructions:'} ${customInstructions.trim()}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    setMessages((prev) => [
      ...prev,
      {
        id: userMsgId,
        conversationId: selectedConvId ?? 0,
        role: 'user',
        content: userSummary,
        toolCalls: [],
        createdAt: new Date().toISOString(),
      },
    ]);

    try {
      const idToken = firebaseUser ? await getFreshIdToken() : null;
      const response = await fetch('/api/url/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          urls: targetUrls,
          instructions: customInstructions.trim() || undefined,
          language,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        errorCode?: string;
        analysisMarkdown?: string;
        sources?: AnalyzedUrlSourceUi[];
        hasBlockedUrls?: boolean;
        suggestAttachmentUpload?: boolean;
        freelanceModeActive?: boolean;
        contextDigest?: string;
        followUpSuggestions?: string[];
        durationMs?: number;
      };

      if (!response.ok || !payload.analysisMarkdown) {
        setErrorNotice(
          classifyLensClientError({
            status: response.status,
            errorCode: payload.errorCode,
            rawMessage: payload.error || `URL analysis failed (${response.status}).`,
            isAr,
          }),
        );
        return;
      }

      const modelMsgId = Date.now() + 1;
      setMessages((prev) => [
        ...prev,
        {
          id: modelMsgId,
          conversationId: selectedConvId ?? 0,
          role: 'model',
          content: payload.analysisMarkdown!,
          toolCalls: [],
          createdAt: new Date().toISOString(),
        },
      ]);
      setMessageMetaById((prev) => ({
        ...prev,
        [modelMsgId]: {
          kind: 'url',
          sources: payload.sources ?? [],
          hasBlockedUrls: Boolean(payload.hasBlockedUrls),
          suggestAttachmentUpload: Boolean(payload.suggestAttachmentUpload),
          freelanceModeActive: Boolean(payload.freelanceModeActive),
          followUpSuggestions: payload.followUpSuggestions ?? [],
          durationMs: payload.durationMs,
        },
      }));
      if (payload.contextDigest) {
        setMultimodalMemory((prev) => [...prev.slice(-2), payload.contextDigest!]);
      }
      setUrlInputs(['']);
      setUrlInstructions('');
    } catch (err) {
      setErrorNotice(
        classifyLensClientError({
          rawMessage: err instanceof Error ? err.message : undefined,
          isAr,
        }),
      );
    } finally {
      setUrlAnalyzing(false);
    }
  };

  const handleAnalyzeVision = async () => {
    if (visionAnalyzing || sending || urlAnalyzing || visionFiles.length === 0) return;
    setErrorNotice(null);
    setVisionAnalyzing(true);
    const filesSnapshot = [...visionFiles];
    const modeSnapshot = visionMode;
    const instructionsSnapshot = visionInstructions.trim();
    setActiveDock('none');

    const userMsgId = Date.now();
    const userSummary = [
      isAr
        ? `تحليل بصري (${filesSnapshot.length} ملف): ${filesSnapshot.map((f) => f.fileName).join('، ')}`
        : `Visual analysis (${filesSnapshot.length} file${filesSnapshot.length > 1 ? 's' : ''}): ${filesSnapshot.map((f) => f.fileName).join(', ')}`,
      instructionsSnapshot
        ? `${isAr ? 'التعليمات:' : 'Instructions:'} ${instructionsSnapshot}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    setMessages((prev) => [
      ...prev,
      {
        id: userMsgId,
        conversationId: selectedConvId ?? 0,
        role: 'user',
        content: userSummary,
        toolCalls: [],
        createdAt: new Date().toISOString(),
      },
    ]);

    try {
      const idToken = firebaseUser ? await getFreshIdToken() : null;
      let userProfile = null;
      if (firebaseUser) {
        try {
          const status = await loadProfessionalProfileStatus(firebaseUser.uid);
          if (status.hasMeaningfulData && status.profile) {
            userProfile = status.profile;
          }
        } catch {
          // Graceful fallback: server may load profile via Admin SDK or prompt completion cleanly
          userProfile = null;
        }
      }

      const response = await fetch('/api/vision/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          items: filesSnapshot.map((f) => ({
            fileName: f.fileName,
            mimeType: f.mimeType,
            base64: f.base64,
          })),
          mode: modeSnapshot,
          instructions: instructionsSnapshot || undefined,
          language,
          priorVisualMemory: combinedMultimodalContext,
          userProfile,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        errorCode?: string;
        analysisMarkdown?: string;
        effectiveMode?: string;
        thinkingLevel?: string;
        imageCount?: number;
        freelanceSignalsDetected?: boolean;
        classification?: ImageClassificationResult;
        opportunityReport?: OpportunityDecisionReport;
        contextDigest?: string;
        followUpSuggestions?: string[];
        durationMs?: number;
      };

      if (!response.ok || !payload.analysisMarkdown) {
        setErrorNotice(
          classifyLensClientError({
            status: response.status,
            errorCode: payload.errorCode,
            rawMessage: payload.error || `Vision analysis failed (${response.status}).`,
            isAr,
          }),
        );
        return;
      }

      const modelMsgId = Date.now() + 1;
      setMessages((prev) => [
        ...prev,
        {
          id: modelMsgId,
          conversationId: selectedConvId ?? 0,
          role: 'model',
          content: payload.analysisMarkdown!,
          toolCalls: [],
          createdAt: new Date().toISOString(),
        },
      ]);
      setMessageMetaById((prev) => ({
        ...prev,
        [modelMsgId]: {
          kind: 'vision',
          visionMode: payload.effectiveMode,
          thinkingLevel: payload.thinkingLevel,
          imageCount: payload.imageCount ?? filesSnapshot.length,
          freelanceModeActive: Boolean(payload.freelanceSignalsDetected),
          classification: payload.classification,
          opportunityReport: payload.opportunityReport,
          followUpSuggestions: payload.followUpSuggestions ?? [],
          durationMs: payload.durationMs,
        },
      }));
      if (payload.contextDigest) {
        setMultimodalMemory((prev) => [...prev.slice(-2), payload.contextDigest!]);
      }

      for (const f of filesSnapshot) {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      }
      setVisionFiles([]);
      setVisionInstructions('');
    } catch (err) {
      setErrorNotice(
        classifyLensClientError({
          rawMessage: err instanceof Error ? err.message : undefined,
          isAr,
        }),
      );
    } finally {
      setVisionAnalyzing(false);
    }
  };

  const sendMessageText = async (rawText?: string) => {
    const text = (rawText ?? input).trim();
    if (!text || sending || urlAnalyzing || visionAnalyzing) return;

    if (!authReady) {
      return;
    }

    if (!firebaseUser) {
      setErrorNotice(
        classifyLensClientError({
          errorCode: 'missing_auth_header',
          isAr,
        }),
      );
      setAuthModalOpen(true);
      return;
    }

    setErrorNotice(null);
    setSending(true);
    setInput('');
    setStreamingContent('');
    setStreamingTools([]);
    setActiveToolName(null);
    setPendingConfirmations([]);

    const optimisticUser: AiMessageRecord = {
      id: Date.now(),
      conversationId: selectedConvId ?? 0,
      role: 'user',
      content: text,
      toolCalls: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    const rollbackUnsent = () => {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
      setInput((curr) => (curr.trim() ? curr : text));
    };

    const controller = new AbortController();
    abortRef.current = controller;

    let activeConvId = selectedConvId;
    let userMessagePersisted = false;

    try {
      // 1. Ensure a Firestore conversation exists and persist the user message first.
      if (!activeConvId) {
        const createdConv = await createLensConversation(text.slice(0, 72));
        activeConvId = createdConv.id;
        skipNextLoadRef.current = activeConvId;
        setSelectedConvId(activeConvId);
      }

      const savedUserMsg = await saveLensMessage({
        conversationId: activeConvId,
        role: 'user',
        content: text,
      });
      userMessagePersisted = true;
      setMessages((prev) =>
        prev.map((m) => (m.id === optimisticUser.id ? savedUserMsg : m)),
      );

      const historyPayload = [
        ...messages.slice(-15).map((m) => ({
          role: m.role,
          content: m.content,
        })),
        { role: 'user' as const, content: text },
      ];
      const workspaceContext = await getLensWorkspaceSnapshot();

      const executeStreamRequest = async (forceTokenRefresh: boolean) => {
        const idToken = await getFreshIdToken(forceTokenRefresh);
        if (!idToken) {
          throw Object.assign(new Error('Authentication session expired.'), {
            status: 401,
            errorCode: 'token_expired',
          });
        }
        return fetch('/api/lens/chat/stream', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            conversationId: activeConvId,
            message: text,
            language,
            currentPage: activePage,
            multimodalContext: combinedMultimodalContext,
            history: historyPayload,
            workspaceContext,
          }),
        });
      };

      let response = await executeStreamRequest(false);
      // Automatically force-refresh Firebase ID token once if expired (HTTP 401)
      if (response.status === 401) {
        response = await executeStreamRequest(true);
      }

      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || !contentType.includes('text/event-stream')) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
          errorCode?: string;
          errorCategory?: string;
        };
        if (!userMessagePersisted) {
          rollbackUnsent();
        }
        setErrorNotice(
          classifyLensClientError({
            status: response.status,
            errorCode: payload.errorCode,
            errorCategory: payload.errorCategory,
            rawMessage: payload.error || `Lens AI request failed (${response.status}).`,
            isAr,
          }),
        );
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('Streaming response body is unavailable.');
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let receivedDone = false;
      let receivedMeta = false;
      let streamedText = '';
      let latestConvId = activeConvId;

      const processEventBlock = async (block: string) => {
        const dataLines = block
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim());
        if (!dataLines.length) return;
        const jsonStr = dataLines.join('\n');
        let evt: Record<string, unknown>;
        try {
          evt = JSON.parse(jsonStr) as Record<string, unknown>;
        } catch {
          return;
        }

        if (evt.type === 'meta') {
          receivedMeta = true;
          if (typeof evt.conversationId === 'number' && evt.conversationId > 0) {
            latestConvId = evt.conversationId;
          }
        } else if (evt.type === 'delta' && typeof evt.text === 'string') {
          streamedText += evt.text;
          setStreamingContent(streamedText);
        } else if (evt.type === 'tool_start' && typeof evt.toolName === 'string') {
          setActiveToolName(evt.toolName);
        } else if (evt.type === 'tool_result' && evt.trace) {
          setActiveToolName(null);
          setStreamingTools((prev) => [...prev, evt.trace as ToolExecutionTrace]);
        } else if (evt.type === 'client_action' && evt.action) {
          await applyClientActions([
            evt.action as { type: string; page?: string; mode?: string; scope?: string },
          ]);
        } else if (evt.type === 'done') {
          receivedDone = true;
          const convId =
            typeof evt.conversationId === 'number' && evt.conversationId > 0
              ? evt.conversationId
              : latestConvId;
          const rawModel = evt.message as AiMessageRecord | undefined;
          if (rawModel && convId) {
            const persistedModel = await saveLensMessage({
              conversationId: convId,
              role: 'model',
              content: rawModel.content,
              toolCalls: rawModel.toolCalls ?? [],
            });
            setMessages((prev) => [...prev, persistedModel]);
          }
          if (Array.isArray(evt.pendingConfirmations)) {
            setPendingConfirmations(evt.pendingConfirmations as PendingConfirmation[]);
          }
          setStreamingContent('');
          setStreamingTools([]);
          setActiveToolName(null);
          await loadConversations();
        } else if (evt.type === 'error') {
          if (!receivedMeta && !userMessagePersisted) {
            rollbackUnsent();
          }
          setStreamingContent('');
          setStreamingTools([]);
          setActiveToolName(null);
          setErrorNotice(
            classifyLensClientError({
              errorCode: typeof evt.errorCode === 'string' ? evt.errorCode : undefined,
              errorCategory: typeof evt.errorCategory === 'string' ? evt.errorCategory : undefined,
              rawMessage: typeof evt.message === 'string' ? evt.message : undefined,
              isAr,
            }),
          );
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';
        for (const block of blocks) {
          if (block.trim()) {
            await processEventBlock(block);
          }
        }
      }

      if (buffer.trim()) {
        await processEventBlock(buffer);
      }

      if (!receivedDone && streamedText.trim()) {
        setStreamingContent('');
        setErrorNotice(
          classifyLensClientError({
            rawMessage: isAr
              ? 'انقطع البث قبل تأكيد حفظ الرد في قاعدة البيانات.'
              : 'Stream ended before response persistence was confirmed.',
            isAr,
          }),
        );
      }
    } catch (err) {
      if (!userMessagePersisted) {
        rollbackUnsent();
      }
      if ((err as Error)?.name === 'AbortError') {
        setErrorNotice({
          category: 'server_failure',
          message: isAr ? 'تم إيقاف التوليد.' : 'Generation stopped.',
        });
      } else {
        const status = (err as { status?: number })?.status;
        const errorCode = (err as { errorCode?: string })?.errorCode;
        const errorCategory = (err as { errorCategory?: string })?.errorCategory;
        setErrorNotice(
          classifyLensClientError({
            status,
            errorCode,
            errorCategory,
            rawMessage: err instanceof Error ? err.message : undefined,
            isAr,
          }),
        );
      }
    } finally {
      setSending(false);
      setActiveToolName(null);
      abortRef.current = null;
    }
  };

  const handleConfirmTool = async (item: PendingConfirmation) => {
    if (!selectedConvId) return;
    setConfirmBusy(true);
    try {
      const res = await apiRequest<{
        message: AiMessageRecord;
        clientActions?: Array<{ type: string; page?: string; mode?: string; scope?: string }>;
      }>('/api/lens/confirm-tool', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: selectedConvId,
          toolName: item.toolName,
          args: item.args,
        }),
      });
      setMessages((prev) => [...prev, res.message]);
      setPendingConfirmations((prev) => prev.filter((p) => p !== item));
      await applyClientActions(res.clientActions);
      pushToast(isAr ? 'تم تأكيد الإجراء وتنفيذه.' : 'Action confirmed and executed.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Action confirmation failed.', 'error');
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleCopy = async (id: number, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const handleExportMarkdown = (id: number, content: string) => {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `firework-lens-analysis-${id}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleThreadDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setThreadDragActive(false);
    if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
    const result = await prepareVisionFiles(e.dataTransfer.files, visionFiles);
    if (result.error) {
      pushToast(result.error, 'error');
      return;
    }
    if (result.added.length > 0) {
      setVisionFiles((prev) => [...prev, ...result.added]);
      setActiveDock('vision');
    }
  };

  const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user');
  const filteredConvs = conversations.filter((c) =>
    c.title.toLowerCase().includes(historyFilter.trim().toLowerCase()),
  );

  const startNewConversation = () => {
    setSelectedConvId(null);
    setMessages([]);
    setMessageMetaById({});
    setMultimodalMemory([]);
    setPendingConfirmations([]);
    setErrorNotice(null);
    setMobileHistoryOpen(false);
  };

  const statusText = sending
    ? isAr
      ? 'جاري الرد...'
      : 'Responding...'
    : urlAnalyzing
      ? isAr
        ? 'جاري تحليل الرابط...'
        : 'Analyzing URL...'
      : visionAnalyzing
        ? isAr
          ? 'جاري تحليل الملفات...'
          : 'Analyzing visuals...'
        : isAr
          ? 'جاهز'
          : 'Ready';

  return (
    <div
      className={`relative flex h-full overflow-hidden ${
        compact ? 'flex-col' : 'bg-surface md:fw-glass-card md:rounded-lg'
      }`}
    >
      {!compact && (
        <aside className="hidden lg:flex w-64 shrink-0 flex-col border-e border-line bg-panel">
          <div className="p-3.5 border-b border-line">
            <button
              type="button"
              onClick={() => {
                setSelectedConvId(null);
                setMessages([]);
                setMessageMetaById({});
                setMultimodalMemory([]);
                setPendingConfirmations([]);
                setErrorNotice(null);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-fire px-3 py-2 text-xs font-semibold text-fire-contrast hover:bg-fire-hover active:bg-fire-active transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t.lens.newChat}</span>
            </button>
            <div className="relative mt-2.5">
              <Search className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-ink-muted" />
              <input
                type="text"
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
                placeholder={t.lens.searchHistory}
                aria-label={t.lens.searchHistory}
                className="w-full rounded-md border border-line bg-input py-1.5 ps-8 pe-2.5 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {filteredConvs.length === 0 ? (
              <p className="px-2.5 py-6 text-center text-xs text-ink-muted">
                {firebaseUser
                  ? isAr
                    ? 'لا توجد جلسات محفوظة بعد.'
                    : 'No saved sessions yet.'
                  : isAr
                    ? 'سجّل الدخول لحفظ سجل الجلسات.'
                    : 'Sign in to store session history.'}
              </p>
            ) : (
              filteredConvs.map((conv) => (
                <div
                  key={conv.id}
                  className={`group flex items-center gap-1 rounded-md px-2 py-1.5 text-xs transition-colors ${
                    selectedConvId === conv.id
                      ? 'bg-brand-soft text-brand'
                      : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
                  }`}
                >
                  {editingConvId === conv.id ? (
                    <input
                      type="text"
                      value={editingTitle}
                      autoFocus
                      onChange={(e) => setEditingTitle(e.target.value)}
                      onBlur={() => handleRenameConversation(conv.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleRenameConversation(conv.id);
                        if (e.key === 'Escape') setEditingConvId(null);
                      }}
                      className="min-w-0 flex-1 rounded bg-input px-1.5 py-0.5 text-xs text-ink focus:outline-none"
                    />
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setSelectedConvId(conv.id)}
                        className="min-w-0 flex-1 truncate text-start font-medium"
                      >
                        {conv.title}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingConvId(conv.id);
                          setEditingTitle(conv.title);
                        }}
                        aria-label={isAr ? 'إعادة تسمية المحادثة' : 'Rename conversation'}
                        className="opacity-0 group-hover:opacity-100 rounded p-1 text-ink-muted hover:text-ink transition-opacity"
                      >
                        <Edit3 className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteConversation(conv.id)}
                        aria-label={isAr ? 'حذف المحادثة' : 'Delete conversation'}
                        className="opacity-0 group-hover:opacity-100 rounded p-1 text-ink-muted hover:text-danger transition-opacity"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </>
                  )}
                </div>
              ))
            )}
          </div>
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col bg-surface">
        {/* Compact Responsive Chat Header */}
        <div className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-line bg-panel px-2.5 sm:h-auto sm:px-4 sm:py-3">
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            {!compact && (
              <button
                type="button"
                onClick={() => setMobileHistoryOpen(true)}
                aria-label={isAr ? 'سجل المحادثات' : 'Conversation history'}
                className="lg:hidden flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface-hover hover:text-ink transition-colors"
              >
                <History className="h-[19px] w-[19px]" />
              </button>
            )}
            <span className="flex h-8 w-8 items-center justify-center rounded-md border border-fire-border bg-fire-soft text-fire shrink-0">
              <LensSymbol className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] sm:text-sm font-semibold text-ink truncate leading-tight">
                {t.lens.title}
              </h2>
              <p
                className={`text-[11px] sm:text-xs truncate leading-tight mt-0.5 ${
                  sending || urlAnalyzing || visionAnalyzing ? 'text-brand font-medium' : 'text-ink-muted'
                }`}
              >
                {compact ? statusText : (
                  <>
                    <span className="sm:hidden">{statusText}</span>
                    <span className="hidden sm:inline">{t.lens.subtitle}</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {!compact && (
              <button
                type="button"
                onClick={startNewConversation}
                aria-label={t.lens.newChat}
                className="lg:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-input text-ink hover:border-brand-border hover:bg-surface-hover transition-colors"
              >
                <Plus className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setActiveDock((d) => (d === 'url' ? 'none' : 'url'));
              }}
              aria-expanded={activeDock === 'url'}
              aria-label={isAr ? 'تحليل الروابط' : 'Analyze URL'}
              className={`inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center gap-1.5 rounded-lg sm:rounded-md sm:px-2.5 sm:py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeDock === 'url'
                  ? 'border border-brand-border bg-brand-soft text-brand'
                  : 'border border-line bg-input text-ink hover:border-brand-border hover:bg-surface-hover'
              }`}
            >
              <Globe className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className={compact ? 'sr-only' : 'hidden sm:inline'}>
                {isAr ? 'رابط' : 'URL'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveDock((d) => (d === 'vision' ? 'none' : 'vision'));
              }}
              aria-expanded={activeDock === 'vision'}
              aria-label={isAr ? 'تحليل الصور والرؤية الذكية' : 'AI Vision Upload'}
              className={`inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center gap-1.5 rounded-lg sm:rounded-md sm:px-2.5 sm:py-1.5 text-xs font-medium transition-colors whitespace-nowrap relative ${
                activeDock === 'vision' || visionFiles.length > 0
                  ? 'border border-brand-border bg-brand-soft text-brand'
                  : 'border border-line bg-input text-ink hover:border-brand-border hover:bg-surface-hover'
              }`}
            >
              <ImagePlus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              {visionFiles.length > 0 && (
                <span className="sm:hidden absolute -top-1 -end-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-fire px-1 text-[10px] font-bold text-fire-contrast">
                  {visionFiles.length}
                </span>
              )}
              <span className={compact ? 'sr-only' : 'hidden sm:inline'}>
                {isAr
                  ? visionFiles.length > 0
                    ? `رؤية (${visionFiles.length})`
                    : 'رؤية'
                  : visionFiles.length > 0
                    ? `Vision (${visionFiles.length})`
                    : 'Vision'}
              </span>
            </button>

            {compact && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setActivePage('lens');
                    onClose?.();
                  }}
                  aria-label="Expand Lens AI to full workspace"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-hover hover:text-ink"
                >
                  <Maximize2 className="h-4 w-4" />
                </button>
                {onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close Lens AI panel"
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-hover hover:text-ink"
                  >
                    <X className="h-5 w-5 sm:h-4 sm:w-4" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Messages Thread (supports direct drag-and-drop for Universal AI Vision) */}
        <div
          ref={scrollRef}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setThreadDragActive(true);
            }
          }}
          onDragLeave={() => setThreadDragActive(false)}
          onDrop={(e) => void handleThreadDrop(e)}
          className={`fw-touch-scroll relative flex-1 overflow-y-auto px-3.5 py-4 sm:p-4 space-y-4 ${
            threadDragActive ? 'ring-2 ring-inset ring-brand bg-brand-soft/40' : ''
          }`}
        >
          {messages.length === 0 && !sending && !urlAnalyzing && !visionAnalyzing ? (
            <div className="py-3 sm:py-5 space-y-4 sm:space-y-5">
              <div>
                <p className="text-[17px] sm:text-sm font-semibold text-ink">
                  {isAr ? 'لينز AI — الوكيل متعدد الوسائط' : 'Lens AI — Multimodal Workspace Agent'}
                </p>
                <p className="mt-1.5 text-[14px] sm:text-xs text-ink-secondary leading-relaxed">
                  {isAr
                    ? 'وجّه أوامر مساحة العمل، حلّل أي رابط ويب أو مشروع عمل حر، أو ارفع حتى 6 صور ومستندات PDF لتحليل بصري عميق.'
                    : 'Command workspace workflows, analyze any webpage or freelance brief URL, or drop up to 6 images and PDFs for universal visual intelligence.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-stretch gap-2">
                <button
                  type="button"
                  onClick={() => setActiveDock('url')}
                  className="inline-flex min-h-[44px] sm:min-h-0 items-center justify-center sm:justify-start gap-2 rounded-lg sm:rounded-md border border-brand-border bg-brand-soft px-3.5 py-2.5 sm:py-2 text-[13px] sm:text-xs font-medium text-brand hover:bg-brand hover:text-brand-contrast transition-colors"
                >
                  <Globe className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
                  <span>{isAr ? 'تحليل رابط موقع أو مشروع' : 'Analyze Website or Brief URL'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveDock('vision')}
                  className="inline-flex min-h-[44px] sm:min-h-0 items-center justify-center sm:justify-start gap-2 rounded-lg sm:rounded-md border border-fire-border bg-fire-soft px-3.5 py-2.5 sm:py-2 text-[13px] sm:text-xs font-medium text-fire hover:bg-fire hover:text-fire-contrast transition-colors"
                >
                  <Eye className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
                  <span>{isAr ? 'رفع صورة أو PDF للرؤية الذكية' : 'Upload Image or PDF for AI Vision'}</span>
                </button>
              </div>

              <div className="space-y-2">
                {t.lens.suggestedPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendMessageText(prompt)}
                    className="block min-h-[44px] w-full rounded-xl sm:rounded-md border border-line bg-panel px-4 py-3 sm:px-3.5 sm:py-2.5 text-start text-[14px] sm:text-xs text-ink-secondary hover:border-brand-border hover:bg-surface-hover hover:text-ink transition-colors leading-snug"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg) => {
                const meta = messageMetaById[msg.id];
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      dir="auto"
                      className={`px-3.5 py-2.5 sm:px-4 sm:py-3 text-[15px] sm:text-sm leading-[1.6] ${
                        msg.role === 'user'
                          ? 'max-w-[88%] sm:max-w-[85%] rounded-2xl rounded-ee-sm sm:rounded-lg bg-brand text-brand-contrast'
                          : 'max-w-[96%] sm:max-w-[90%] rounded-2xl rounded-es-sm sm:rounded-lg border border-line bg-panel text-ink'
                      }`}
                    >
                      {msg.toolCalls && msg.toolCalls.length > 0 && (
                        <div className="mb-2.5 space-y-1 border-b border-line pb-2">
                          {msg.toolCalls.map((tc, idx) => (
                            <div
                              key={`${tc.toolName}-${idx}`}
                              className="flex items-center gap-2 text-xs text-ink-secondary"
                            >
                              <Wrench className="h-3 w-3 text-brand shrink-0" />
                              <span className="font-mono">{tc.toolName}</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  tc.status === 'error'
                                    ? 'text-danger'
                                    : tc.status === 'requires_confirmation'
                                      ? 'text-warning'
                                      : 'text-success'
                                }
                              >
                                {tc.summary}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {meta?.kind === 'url' && meta.sources && meta.sources.length > 0 && (
                        <div className="mb-3 space-y-1.5 border-b border-line pb-2.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                            <span className="font-semibold uppercase tracking-wide text-brand">
                              {meta.freelanceModeActive
                                ? isAr
                                  ? 'تحليل رابط · وضع العمل الحر'
                                  : 'URL Intelligence · Freelance Mode'
                                : isAr
                                  ? 'تحليل الروابط الشامل'
                                  : 'Universal URL Intelligence'}
                            </span>
                            {meta.durationMs && (
                              <span className="font-mono">{(meta.durationMs / 1000).toFixed(1)}s</span>
                            )}
                          </div>
                          {meta.sources.map((src, sIdx) => (
                            <div
                              key={`${src.normalizedUrl}-${sIdx}`}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5"
                            >
                              {isSafeHttpUrl(src.normalizedUrl) ? (
                                <a
                                  href={src.normalizedUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-w-0 items-center gap-1.5 text-ink hover:text-brand"
                                >
                                  <ExternalLink className="h-3 w-3 shrink-0 text-brand" />
                                  <span className="truncate font-medium">
                                    {src.title || src.domain}
                                  </span>
                                </a>
                              ) : (
                                <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-muted">
                                  <span className="truncate font-medium">
                                    {src.title || src.domain}
                                  </span>
                                </span>
                              )}
                              <span
                                className={`text-[10px] font-mono ${
                                  src.retrievalMethod === 'blocked' ? 'text-warning' : 'text-ink-muted'
                                }`}
                              >
                                {src.retrievalMethod === 'gemini_url_context'
                                  ? 'Gemini URL Context'
                                  : src.retrievalMethod === 'server_html_extract'
                                    ? 'Verified HTML Extract'
                                    : src.retrievalMethod === 'server_pdf_inline'
                                      ? 'PDF Inline'
                                      : src.retrievalMethod === 'server_image_inline'
                                        ? 'Image Inline'
                                        : 'Blocked / Restricted'}
                              </span>
                            </div>
                          ))}
                          {meta.suggestAttachmentUpload && (
                            <button
                              type="button"
                              onClick={() => setActiveDock('vision')}
                              className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-brand-border bg-brand-soft px-2.5 py-1.5 text-xs font-medium text-brand hover:bg-brand hover:text-brand-contrast transition-colors"
                            >
                              <Upload className="h-3.5 w-3.5" />
                              <span>
                                {isAr
                                  ? 'رفع لقطة شاشة أو PDF للصفحة المحمية'
                                  : 'Upload Screenshot / PDF Fallback'}
                              </span>
                            </button>
                          )}
                        </div>
                      )}

                      {meta?.kind === 'vision' && (
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2 text-[11px] text-ink-muted">
                          <span
                            className={`inline-flex items-center gap-1.5 font-semibold uppercase tracking-wide ${
                              meta.opportunityReport && !meta.opportunityReport.needsClarification
                                ? 'text-brand'
                                : 'text-fire'
                            }`}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>
                              {meta.opportunityReport?.needsClarification
                                ? isAr
                                  ? `تحليل بصري · يلزم توضيح (${meta.imageCount ?? 1})`
                                  : `AI Vision · Clarification Needed (${meta.imageCount ?? 1})`
                                : meta.opportunityReport
                                  ? isAr
                                    ? `تقييم فرصة عمل حر ذكي (${meta.imageCount ?? 1})`
                                    : `Freelance Opportunity Evaluation (${meta.imageCount ?? 1})`
                                  : meta.classification
                                    ? isAr
                                      ? `نظام الرؤية الشامل · ${meta.classification.category.replace(/_/g, ' ')} (${meta.imageCount ?? 1})`
                                      : `Universal AI Vision · ${meta.classification.category.replace(/_/g, ' ')} (${meta.imageCount ?? 1})`
                                    : meta.freelanceModeActive
                                      ? isAr
                                        ? `رؤية ذكية · وضع العمل الحر (${meta.imageCount ?? 1})`
                                        : `AI Vision · Freelance Mode (${meta.imageCount ?? 1})`
                                      : isAr
                                        ? `نظام الرؤية الشامل · ${meta.visionMode || 'auto'} (${meta.imageCount ?? 1})`
                                        : `Universal AI Vision · ${meta.visionMode || 'auto'} (${meta.imageCount ?? 1})`}
                            </span>
                          </span>
                          {meta.durationMs && (
                            <span className="font-mono">{(meta.durationMs / 1000).toFixed(1)}s</span>
                          )}
                        </div>
                      )}

                      {meta?.opportunityReport ? (
                        <OpportunityReportCard
                          report={meta.opportunityReport}
                          isAr={isAr}
                          onCompleteProfile={(mode) => {
                            if (mode === 'auth') {
                              setAuthModalOpen(true);
                            } else {
                              setActivePage('professional-profile');
                              if (compact && onClose) onClose();
                            }
                          }}
                        />
                      ) : (
                        renderFormattedText(msg.content)
                      )}

                      {meta?.followUpSuggestions && meta.followUpSuggestions.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-2.5">
                          {meta.followUpSuggestions.map((suggestion) => (
                            <button
                              key={suggestion}
                              type="button"
                              onClick={() => sendMessageText(suggestion)}
                              className="rounded-lg border border-line bg-surface px-2.5 py-1 text-start text-[11px] text-ink-secondary hover:border-brand-border hover:text-ink transition-colors"
                            >
                              {suggestion}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {msg.role === 'model' && (
                      <div className="mt-1 flex items-center gap-3 px-1 text-xs text-ink-muted">
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 hover:text-ink"
                        >
                          {copiedId === msg.id ? (
                            <Check className="h-3 w-3 text-success" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>
                            {copiedId === msg.id
                              ? isAr
                                ? 'تم النسخ'
                                : 'Copied'
                              : isAr
                                ? 'نسخ'
                                : 'Copy'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportMarkdown(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 hover:text-ink"
                        >
                          <Download className="h-3 w-3" />
                          <span>{isAr ? 'تصدير' : 'Export'}</span>
                        </button>
                        {lastUserMessage && !meta && (
                          <button
                            type="button"
                            onClick={() => sendMessageText(lastUserMessage.content)}
                            disabled={sending}
                            className="inline-flex items-center gap-1 hover:text-ink disabled:opacity-50"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>{isAr ? 'إعادة التوليد' : 'Regenerate'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Progressive Streaming Assistant Bubble */}
              {sending && (streamingContent || streamingTools.length > 0 || activeToolName) && (
                <div className="flex flex-col items-start">
                  <div className="max-w-[90%] rounded-lg border border-brand-border bg-panel px-4 py-3 text-sm text-ink">
                    {(streamingTools.length > 0 || activeToolName) && (
                      <div className="mb-2.5 space-y-1 border-b border-line pb-2">
                        {streamingTools.map((tc, idx) => (
                          <div
                            key={`st-${tc.toolName}-${idx}`}
                            className="flex items-center gap-2 text-xs text-ink-secondary"
                          >
                            <Wrench className="h-3 w-3 text-brand shrink-0" />
                            <span className="font-mono">{tc.toolName}</span>
                            <span>·</span>
                            <span className="text-success">{tc.summary}</span>
                          </div>
                        ))}
                        {activeToolName && (
                          <div className="flex items-center gap-2 text-xs text-brand">
                            <Wrench className="h-3 w-3 animate-spin shrink-0" />
                            <span className="font-mono">{activeToolName}</span>
                            <span>{isAr ? 'جاري التنفيذ...' : 'running...'}</span>
                          </div>
                        )}
                      </div>
                    )}
                    {streamingContent ? (
                      renderFormattedText(streamingContent)
                    ) : (
                      <span className="text-xs text-ink-secondary">
                        {isAr ? 'جاري معالجة الطلب...' : 'Processing request...'}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {pendingConfirmations.length > 0 && (
            <div className="space-y-2">
              {pendingConfirmations.map((item, idx) => (
                <div
                  key={`${item.toolName}-${idx}`}
                  className="rounded-md border border-warning/30 bg-warning-soft p-3.5 text-xs"
                >
                  <p className="font-medium text-ink">
                    {isAr ? 'مطلوب تأكيد التنفيذ' : 'Confirmation required'}
                  </p>
                  <p className="mt-1 text-ink-secondary">{item.description}</p>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={confirmBusy}
                      onClick={() => handleConfirmTool(item)}
                      className="rounded-lg bg-brand px-3 py-1.5 font-medium text-brand-contrast hover:bg-brand-hover disabled:opacity-50"
                    >
                      {isAr ? 'تأكيد وتنفيذ' : 'Confirm & Execute'}
                    </button>
                    <button
                      type="button"
                      disabled={confirmBusy}
                      onClick={() =>
                        setPendingConfirmations((prev) => prev.filter((p) => p !== item))
                      }
                      className="rounded-lg border border-line bg-surface px-3 py-1.5 font-medium text-ink-secondary hover:text-ink"
                    >
                      {t.actions.cancel}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {(urlAnalyzing || visionAnalyzing) && (
            <div className="flex items-center gap-2 text-xs text-ink-secondary">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-brand shrink-0" />
              <span>
                {urlAnalyzing
                  ? isAr
                    ? 'جاري استخراج محتوى الرابط وتحليله بذكاء Gemini...'
                    : 'Retrieving webpage content and running Gemini URL Intelligence...'
                  : isAr
                    ? 'جاري تحليل الصور والمستندات بنظام الرؤية الشامل...'
                    : 'Running Universal AI Vision multimodal analysis...'}
              </span>
            </div>
          )}

          {sending && !streamingContent && !activeToolName && streamingTools.length === 0 && (
            <div className="flex items-center gap-2 text-xs text-ink-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-brand shrink-0" />
              <span>{isAr ? 'جاري التفكير...' : 'Thinking...'}</span>
            </div>
          )}

          {errorNotice && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
            >
              <span className="min-w-0 flex-1">{errorNotice.message}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {(errorNotice.category === 'not_signed_in' ||
                  errorNotice.category === 'session_expired') && (
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="rounded-lg bg-fire px-2.5 py-1 text-[11px] font-semibold text-fire-contrast hover:bg-fire-hover"
                  >
                    {isAr ? 'تسجيل الدخول' : 'Sign In'}
                  </button>
                )}
                {errorNotice.category === 'session_expired' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await getFreshIdToken(true);
                      await refreshProfile();
                      setErrorNotice(null);
                    }}
                    className="rounded-lg border border-danger/40 px-2.5 py-1 text-[11px] font-medium text-danger hover:bg-danger/10"
                  >
                    {isAr ? 'تحديث الجلسة' : 'Refresh Session'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Multimodal URL Analyzer or Vision Uploader Drawer */}
        {activeDock === 'url' && (
          <UrlAnalyzerDrawer
            isAr={isAr}
            busy={urlAnalyzing || sending || visionAnalyzing}
            urls={urlInputs}
            setUrls={setUrlInputs}
            instructions={urlInstructions}
            setInstructions={setUrlInstructions}
            onAnalyze={(u, inst) => void handleAnalyzeUrls(u, inst)}
            onClose={() => setActiveDock('none')}
            onSwitchToVisionFallback={() => setActiveDock('vision')}
          />
        )}

        {activeDock === 'vision' && (
          <VisionAnalyzerDrawer
            isAr={isAr}
            busy={visionAnalyzing || sending || urlAnalyzing}
            files={visionFiles}
            setFiles={setVisionFiles}
            mode={visionMode}
            setMode={setVisionMode}
            instructions={visionInstructions}
            setInstructions={setVisionInstructions}
            onAnalyze={() => void handleAnalyzeVision()}
            onClose={() => setActiveDock('none')}
          />
        )}

        {/* Active Multimodal Memory Strip */}
        {multimodalMemory.length > 0 && (
          <div className="flex items-center justify-between gap-2 border-t border-line bg-surface px-4 py-1.5 text-[11px] text-ink-secondary">
            <span className="truncate">
              {isAr
                ? `سياق التحليل النشط محفوظ (${multimodalMemory.length}) — يمكنك طرح أسئلة متابعة مباشرة.`
                : `Active URL & Visual context in memory (${multimodalMemory.length}) — ask follow-up questions below.`}
            </span>
            <button
              type="button"
              onClick={() => setMultimodalMemory([])}
              className="shrink-0 text-ink-muted hover:text-ink"
            >
              {isAr ? 'مسح' : 'Clear'}
            </button>
          </div>
        )}

        {/* Instant Pasted-URL Shortcut */}
        {detectedComposerUrls.length > 0 && activeDock === 'none' && (
          <div className="flex items-center justify-between gap-2 border-t border-line bg-surface px-4 py-1.5 text-xs">
            <span className="truncate text-ink-secondary">
              {isAr
                ? `تم رصد ${detectedComposerUrls.length} رابط في رسالتك.`
                : `Detected ${detectedComposerUrls.length} URL${detectedComposerUrls.length > 1 ? 's' : ''} in your message.`}
            </span>
            <button
              type="button"
              disabled={urlAnalyzing || sending || visionAnalyzing}
              onClick={() => {
                const rest = input
                  .replace(/https?:\/\/[^\s<>()]+/gi, '')
                  .trim();
                setInput('');
                void handleAnalyzeUrls(detectedComposerUrls, rest);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-brand-border bg-brand-soft px-2.5 py-1 text-[11px] font-medium text-brand hover:bg-brand hover:text-brand-contrast transition-colors"
            >
              <Globe className="h-3 w-3" />
              <span>{isAr ? 'تحليل الرابط الآن' : 'Analyze URL Now'}</span>
            </button>
          </div>
        )}

        {/* Auto-Growing Multiline Mobile-First Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessageText();
          }}
          className="shrink-0 border-t border-line bg-panel px-2.5 py-2 sm:p-3"
        >
          <div className="flex items-end gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setActiveDock((d) => (d === 'vision' ? 'none' : 'vision'))}
              aria-label={isAr ? 'إرفاق صورة أو PDF' : 'Attach image or PDF'}
              className={`sm:hidden flex h-11 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                activeDock === 'vision' || visionFiles.length > 0
                  ? 'bg-brand-soft text-brand'
                  : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
              }`}
            >
              <ImagePlus className="h-5 w-5" />
            </button>
            <textarea
              ref={textareaRef}
              dir="auto"
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessageText();
                }
              }}
              placeholder={t.lens.placeholder}
              aria-label="Message Lens AI"
              className="flex-1 resize-none rounded-2xl sm:rounded-md border border-line bg-input px-3.5 py-2.5 text-[16px] sm:text-sm leading-snug text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none max-h-[120px] sm:max-h-[144px]"
            />
            {sending ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                aria-label="Stop generation"
                className="flex h-11 w-11 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full sm:rounded-md bg-danger text-brand-contrast hover:opacity-90 transition-opacity"
              >
                <Square className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() || urlAnalyzing || visionAnalyzing}
                aria-label="Send message to Lens AI"
                className="flex h-11 w-11 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full sm:rounded-md bg-brand text-brand-contrast hover:bg-brand-hover disabled:opacity-40 transition-colors"
              >
                <Send className="h-4 w-4 rtl:-scale-x-100" />
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Mobile & Tablet Slide-Over Conversation History Drawer */}
      <FrostedBackdrop
        open={!compact && mobileHistoryOpen}
        variant="drawer"
        intensity="standard"
        className="lg:hidden"
        onDismiss={() => setMobileHistoryOpen(false)}
        ariaLabel={isAr ? 'سجل المحادثات' : 'Conversation history'}
      >
        <div className="flex w-[84vw] max-w-[320px] flex-col h-full bg-nav-bg text-nav-ink border-e border-nav-border pt-safe pb-safe shadow-2xl">
            <div className="flex h-[54px] shrink-0 items-center justify-between px-4 border-b border-nav-border">
              <span className="text-[15px] font-semibold text-nav-ink">
                {isAr ? 'سجل المحادثات' : 'Chat History'}
              </span>
              <button
                type="button"
                onClick={() => setMobileHistoryOpen(false)}
                aria-label={isAr ? 'إغلاق السجل' : 'Close history'}
                className="fw-tap flex items-center justify-center rounded-lg text-nav-muted hover:bg-nav-hover hover:text-nav-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-3 border-b border-nav-border space-y-2.5">
              <button
                type="button"
                onClick={startNewConversation}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-fire px-3 py-2.5 text-sm font-semibold text-fire-contrast hover:bg-fire-hover"
              >
                <Plus className="h-4 w-4" />
                <span>{t.lens.newChat}</span>
              </button>
              <div className="relative">
                <Search className="pointer-events-none absolute start-3 top-3 h-4 w-4 text-nav-muted" />
                <input
                  type="text"
                  value={historyFilter}
                  onChange={(e) => setHistoryFilter(e.target.value)}
                  placeholder={t.lens.searchHistory}
                  aria-label={t.lens.searchHistory}
                  className="w-full rounded-lg border border-nav-border bg-nav-surface py-2.5 ps-9 pe-3 text-[15px] text-nav-ink placeholder:text-nav-muted focus:border-brand focus:outline-none"
                />
              </div>
            </div>

            <div className="fw-touch-scroll flex-1 overflow-y-auto p-2 space-y-1">
              {filteredConvs.length === 0 ? (
                <p className="px-3 py-8 text-center text-xs text-nav-muted">
                  {firebaseUser
                    ? isAr
                      ? 'لا توجد جلسات محفوظة بعد.'
                      : 'No saved sessions yet.'
                    : isAr
                      ? 'سجّل الدخول لحفظ سجل الجلسات.'
                      : 'Sign in to store session history.'}
                </p>
              ) : (
                filteredConvs.map((conv) => (
                  <div
                    key={conv.id}
                    className={`flex min-h-[46px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm transition-colors ${
                      selectedConvId === conv.id
                        ? 'bg-[#151F2D] text-brand'
                        : 'text-nav-muted hover:bg-nav-surface hover:text-nav-ink'
                    }`}
                  >
                    {editingConvId === conv.id ? (
                      <input
                        type="text"
                        value={editingTitle}
                        autoFocus
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onBlur={() => handleRenameConversation(conv.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleRenameConversation(conv.id);
                          if (e.key === 'Escape') setEditingConvId(null);
                        }}
                        className="min-w-0 flex-1 rounded bg-input px-2 py-1 text-sm text-ink focus:outline-none"
                      />
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedConvId(conv.id);
                            setMobileHistoryOpen(false);
                          }}
                          className="min-w-0 flex-1 truncate text-start font-medium py-1.5"
                        >
                          {conv.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingConvId(conv.id);
                            setEditingTitle(conv.title);
                          }}
                          aria-label={isAr ? 'إعادة تسمية المحادثة' : 'Rename conversation'}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-nav-muted hover:text-nav-ink"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteConversation(conv.id)}
                          aria-label={isAr ? 'حذف المحادثة' : 'Delete conversation'}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-nav-muted hover:text-danger"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
        </div>
      </FrostedBackdrop>
    </div>
  );
}

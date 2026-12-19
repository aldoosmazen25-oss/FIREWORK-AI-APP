import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Bookmark,
  Briefcase,
  Calendar,
  CalendarClock,
  CheckSquare,
  Compass,
  FileText,
  FolderKanban,
  Layers,
  Moon,
  Plus,
  Send,
  Sun,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import { formatBudget } from '../utils/domain';
import type {
  ConversationRecord,
  EngagementRecord,
  FreelancerSummary,
  ProjectRecord,
  ProposalRecord,
  SavedItemRecord,
  TaskRecord,
} from '../types/app';
import { LensSymbol } from '../components/BrandIcons';

interface DashboardPayload {
  stats: {
    activeEngagements: number;
    publishedProjects: number;
    pendingProposals: number;
    receivedProposals: number;
    openTasks: number;
    completedTasks: number;
    savedItems: number;
    unreadMessages: number;
  };
  activeEngagements: EngagementRecord[];
  publishedProjects: ProjectRecord[];
  pendingProposals: ProposalRecord[];
  receivedProposals: ProposalRecord[];
  tasks: TaskRecord[];
  upcomingDeadlines: TaskRecord[];
  recentMessages: ConversationRecord[];
  savedItems: SavedItemRecord[];
  recommendedProjects: ProjectRecord[];
  recommendedFreelancers: FreelancerSummary[];
  recentActivity: Array<{ id: number; action: string; summary: string; createdAt: string }>;
}

/** Clean architectural empty-state medallion using centralized brand tokens */
function EmptyStateMedallion({
  icon,
  title,
  description,
  tone = 'neutral',
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description?: string;
  tone?: 'brand' | 'neutral';
  action?: React.ReactNode;
}) {
  const badgeClasses =
    tone === 'brand'
      ? 'border-brand-border bg-brand-soft text-brand'
      : 'border-line bg-panel text-ink-secondary';

  return (
    <div className="flex flex-col items-center justify-center px-6 py-9 text-center">
      <div className={`flex h-11 w-11 items-center justify-center rounded-lg border ${badgeClasses}`}>
        {icon}
      </div>
      <p className="mt-3.5 text-sm font-medium text-ink">{title}</p>
      {description && (
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-ink-secondary">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Elevated Lens AI Command Surface with Restrained Fire Orange Focus Accent */
function LensCenterpieceCommand({
  value,
  onChange,
  onSubmit,
  onSelectChip,
  placeholder,
  title,
  subtitle,
  actionLabel,
  chips,
}: {
  value: string;
  onChange: (next: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onSelectChip: (prompt: string) => void;
  placeholder: string;
  title: string;
  subtitle: string;
  actionLabel: string;
  chips: readonly string[];
}) {
  return (
    <section aria-label={title} className="fw-lens-centerpiece">
      <div className="fw-lens-inner p-4 sm:p-6">
        <div className="mb-3.5 sm:mb-4 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <span className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg border border-fire-border bg-fire-soft text-fire">
              <LensSymbol className="h-4 w-4 sm:h-5 sm:w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="fw-mobile-h2 font-display text-[17px] sm:text-lg font-semibold tracking-tight text-ink">
                {title}
              </h2>
              <p className="text-[13px] sm:text-xs leading-relaxed text-ink-secondary">{subtitle}</p>
            </div>
          </div>
        </div>

        <form onSubmit={onSubmit} className="relative flex items-center gap-2">
          <div className="relative flex flex-1 items-center rounded-xl sm:rounded-lg border border-line bg-input ps-3.5 pe-1.5 py-1.5 sm:px-4 sm:py-2.5 transition-colors focus-within:border-brand">
            <input
              type="text"
              dir="auto"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder={placeholder}
              aria-label={title}
              className="w-full bg-transparent py-1.5 sm:py-0 text-[16px] sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none"
            />
            <button
              type="submit"
              disabled={!value.trim()}
              aria-label={actionLabel}
              className="ms-1.5 sm:ms-2 inline-flex h-10 sm:h-auto shrink-0 items-center justify-center gap-1.5 rounded-lg sm:rounded-md bg-brand px-3 sm:px-4 sm:py-2 text-xs font-semibold text-brand-contrast transition-colors duration-150 hover:bg-brand-hover active:bg-brand-active disabled:opacity-40 whitespace-nowrap"
            >
              <Send className="h-4 w-4 sm:h-3.5 sm:w-3.5 rtl:rotate-180" />
              <span className="hidden sm:inline">{actionLabel}</span>
            </button>
          </div>
        </form>

        {/* Quick-Action Utility Prompts — horizontal thumb scroller on mobile, wrapped on desktop */}
        <div className="fw-no-scrollbar mt-3 flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-2 pb-0.5 sm:pb-0">
          {chips.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onSelectChip(prompt)}
              className="inline-flex min-h-[38px] sm:min-h-0 shrink-0 items-center rounded-lg sm:rounded-md border border-line bg-panel px-3 py-1.5 text-[13px] sm:text-xs font-medium text-ink-secondary transition-colors duration-150 hover:border-brand-border hover:bg-surface-hover hover:text-ink whitespace-nowrap"
            >
              <span>{prompt}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

export function DashboardView({ modeView = 'home' }: { modeView?: 'home' | 'workspace' }) {
  const {
    firebaseUser,
    profile,
    language,
    t,
    setActivePage,
    setAuthModalOpen,
    switchMode,
    askLensWithPrompt,
    refreshTrigger,
  } = useApp();

  const [data, setData] = useState<DashboardPayload | null>(null);
  const [publicProjects, setPublicProjects] = useState<ProjectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [quickLensInput, setQuickLensInput] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    if (firebaseUser) {
      apiRequest<DashboardPayload>('/api/dashboard')
        .then((res) => {
          if (active) setData(res);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      apiRequest<{ projects: ProjectRecord[] }>('/api/projects?status=open')
        .then((res) => {
          if (active) setPublicProjects((res.projects ?? []).slice(0, 6));
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [firebaseUser, refreshTrigger]);

  const handleQuickLens = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickLensInput.trim()) return;
    askLensWithPrompt(quickLensInput.trim(), false);
    setQuickLensInput('');
  };

  const handleChipPrompt = (prompt: string) => {
    askLensWithPrompt(prompt, false);
  };

  const isAr = language === 'ar';

  // ============================================================
  // UNAUTHENTICATED WORKSPACE OVERVIEW (Live Database Marketplace)
  // ============================================================
  if (!firebaseUser) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <section className="flex flex-col gap-3.5 sm:gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-line pb-4 sm:pb-5">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold tracking-wide">
              <span className="text-fire">{t.brand}</span>
              <span className="mx-1.5 text-ink-muted" aria-hidden="true">·</span>
              <span className="text-brand">{t.lensAi}</span>
            </p>
            <h1 className="font-display text-[24px] sm:text-3xl font-semibold tracking-tight text-balance text-ink">
              {t.dashboard.guestHeading}
            </h1>
            <p className="max-w-2xl text-[14px] sm:text-sm leading-relaxed text-ink-secondary">{t.dashboard.guestSub}</p>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex min-h-[44px] sm:min-h-0 items-center justify-center gap-2 rounded-lg sm:rounded-md bg-fire px-3.5 sm:px-4 py-2.5 text-xs font-semibold text-fire-contrast transition-colors hover:bg-fire-hover active:bg-fire-active whitespace-nowrap"
            >
              <span>{t.dashboard.guestSignInCta}</span>
              <ArrowUpRight className="h-3.5 w-3.5 rtl:-scale-x-100" />
            </button>
            <button
              type="button"
              onClick={() => setActivePage('discover-projects')}
              className="inline-flex min-h-[44px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg sm:rounded-md border border-line-strong bg-surface-subtle px-3 sm:px-3.5 py-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-hover whitespace-nowrap"
            >
              <Compass className="h-3.5 w-3.5 text-brand" />
              <span>{t.nav.discoverProjects}</span>
            </button>
          </div>
        </section>

        {/* Divided Navy Utility Status Strip */}
        <section
          aria-label={t.dashboard.workspaceTitle}
          className="grid grid-cols-1 divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface sm:grid-cols-3 sm:divide-x sm:divide-y-0"
        >
          <button
            type="button"
            onClick={() => setActivePage('discover-projects')}
            className="flex items-center justify-between gap-3 px-5 py-3.5 text-start transition-colors hover:bg-surface-hover"
          >
            <span className="inline-flex items-center gap-2.5 text-xs font-medium text-ink-secondary">
              <Briefcase className="h-4 w-4 text-fire shrink-0" />
              <span>{t.dashboard.openBriefs}</span>
            </span>
            <span className="font-mono text-sm font-semibold tabular-nums text-ink">
              {loading ? '—' : publicProjects.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActivePage('lens')}
            className="flex items-center justify-between gap-3 px-5 py-3.5 text-start transition-colors hover:bg-surface-hover"
          >
            <span className="inline-flex items-center gap-2.5 text-xs font-medium text-ink">
              <LensSymbol className="h-4 w-4 text-brand shrink-0" />
              <span>{t.dashboard.lensAgentReady}</span>
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-brand shrink-0 rtl:-scale-x-100" />
          </button>

          <button
            type="button"
            onClick={() => setActivePage('integrations')}
            className="flex items-center justify-between gap-3 px-5 py-3.5 text-start transition-colors hover:bg-surface-hover"
          >
            <span className="inline-flex items-center gap-2.5 text-xs font-medium text-ink">
              <Layers className="h-4 w-4 text-ink-secondary shrink-0" />
              <span>{t.dashboard.googleWorkspaceReady}</span>
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-ink-muted shrink-0 rtl:-scale-x-100" />
          </button>
        </section>

        {/* Elevated Lens AI Centerpiece */}
        <LensCenterpieceCommand
          value={quickLensInput}
          onChange={setQuickLensInput}
          onSubmit={handleQuickLens}
          onSelectChip={handleChipPrompt}
          placeholder={t.lens.placeholder}
          title={t.dashboard.lensHeroTitle}
          subtitle={t.dashboard.lensHeroSub}
          actionLabel={t.lensAi}
          chips={t.dashboard.lensQuickChips}
        />

        {/* Asymmetric Workspace Panels */}
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          <section className="fw-glass-card lg:col-span-8 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-6 py-4">
              <div>
                <h3 className="text-sm font-semibold text-ink">{t.nav.discoverProjects}</h3>
                <p className="text-xs text-ink-secondary">{t.dashboard.liveMarketplaceDesc}</p>
              </div>
              <button
                type="button"
                onClick={() => setActivePage('discover-projects')}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand transition-colors hover:text-brand-hover whitespace-nowrap"
              >
                <span>{t.dashboard.viewAll}</span>
                <ArrowUpRight className="h-3.5 w-3.5 rtl:-scale-x-100" />
              </button>
            </div>

            {loading ? (
              <div className="p-6 space-y-3">
                <div className="h-12 rounded-md bg-panel animate-pulse" />
                <div className="h-12 rounded-md bg-panel animate-pulse" />
              </div>
            ) : publicProjects.length === 0 ? (
              <EmptyStateMedallion
                icon={<Compass className="h-5 w-5" />}
                title={t.projects.emptyTitle}
                description={t.projects.emptyDesc}
                tone="brand"
                action={
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="rounded-md bg-fire px-4 py-2 text-xs font-semibold text-fire-contrast transition-colors hover:bg-fire-hover"
                  >
                    {t.dashboard.guestSignInCta}
                  </button>
                }
              />
            ) : (
              <div className="divide-y divide-line">
                {publicProjects.map((project) => (
                  <button
                    key={project.id}
                    type="button"
                    onClick={() => setActivePage('discover-projects')}
                    className="flex w-full items-center justify-between gap-4 px-6 py-4 text-start transition-colors hover:bg-surface-hover"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">{project.title}</p>
                      <p className="mt-0.5 text-xs text-ink-secondary">
                        {project.category} · {project.duration} · {project.experienceLevel}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-medium tabular-nums text-ink shrink-0">
                      {formatBudget(project.budgetType, project.budgetMin, project.budgetMax)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <div className="lg:col-span-4 space-y-4">
            <section className="fw-glass-card rounded-lg divide-y divide-line overflow-hidden">
              <div className="p-5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-md border border-fire-border bg-fire-soft text-fire">
                    <LensSymbol className="h-4 w-4" />
                  </span>
                  <p className="text-xs font-semibold text-ink">
                    {isAr ? 'وكيل مساحة العمل لينز AI' : 'Lens AI Workspace Agent'}
                  </p>
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
                  {isAr
                    ? 'بدّل بين وضع العمل والسكون، واستعلم عن مشاريع قاعدة البيانات، وأنشئ المهام، وحلّل الروابط والملفات عبر لينز AI.'
                    : 'Switch Work/Sleep Mode, query Firestore projects, create tasks, and analyze URLs and files with Lens AI.'}
                </p>
              </div>
              <div className="p-5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-md border border-line bg-panel text-ink-secondary">
                    <Users className="h-4 w-4" />
                  </span>
                  <p className="text-xs font-semibold text-ink">
                    {isAr ? 'مسارات مخصصة للعملاء والمستقلين' : 'Role-Aware Freelancer & Client Flows'}
                  </p>
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
                  {isAr
                    ? 'انشر تفاصيل المشاريع، وقيّم العروض، وتابع المعالم، وتواصل عبر محادثات خاصة منظمة.'
                    : 'Publish structured briefs, evaluate proposals, track milestones, and collaborate in private threads.'}
                </p>
              </div>
              <div className="p-5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-md border border-line bg-panel text-ink-secondary">
                    <Layers className="h-4 w-4" />
                  </span>
                  <p className="text-xs font-semibold text-ink">
                    {isAr ? 'تكامل مباشر مع Google Workspace' : 'Google Workspace Native Integration'}
                  </p>
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
                  {isAr
                    ? 'اربط Gmail ومستندات Google ومهام Google ونماذج Google وGoogle Meet مباشرة من الشريط الجانبي.'
                    : 'Connect Gmail, Google Docs, Google Tasks, Google Forms, and Google Meet directly from your sidebar.'}
                </p>
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================
  // AUTHENTICATED WORKSPACE DASHBOARD
  // ============================================================
  const isClient = profile?.accountType === 'client';
  const isSleep = profile?.mode === 'sleep';
  const stats = data?.stats;

  const statusPills = isClient
    ? [
        {
          label: t.dashboard.publishedProjects,
          value: stats?.publishedProjects ?? 0,
          icon: <Briefcase className="h-4 w-4 text-fire" />,
          onClick: () => setActivePage('my-projects'),
        },
        {
          label: t.dashboard.activeProjects,
          value: stats?.activeEngagements ?? 0,
          icon: <FolderKanban className="h-4 w-4 text-brand" />,
          onClick: () => setActivePage('my-projects'),
        },
        {
          label: t.dashboard.receivedProposals,
          value: stats?.receivedProposals ?? 0,
          icon: <FileText className="h-4 w-4 text-ink-secondary" />,
          onClick: () => setActivePage('my-projects'),
        },
        {
          label: t.dashboard.openTasks,
          value: stats?.openTasks ?? 0,
          icon: <CheckSquare className="h-4 w-4 text-ink-secondary" />,
          onClick: () => setActivePage('tasks'),
        },
      ]
    : [
        {
          label: t.dashboard.activeProjects,
          value: stats?.activeEngagements ?? 0,
          icon: <FolderKanban className="h-4 w-4 text-brand" />,
          onClick: () => setActivePage('my-projects'),
        },
        {
          label: t.dashboard.pendingProposals,
          value: stats?.pendingProposals ?? 0,
          icon: <FileText className="h-4 w-4 text-fire" />,
          onClick: () => setActivePage('my-projects'),
        },
        {
          label: t.dashboard.openTasks,
          value: stats?.openTasks ?? 0,
          icon: <CheckSquare className="h-4 w-4 text-ink-secondary" />,
          onClick: () => setActivePage('tasks'),
        },
        {
          label: t.dashboard.savedItems,
          value: stats?.savedItems ?? 0,
          icon: <Bookmark className="h-4 w-4 text-ink-secondary" />,
          onClick: () => setActivePage('saved'),
        },
      ];

  const greetingHeading =
    modeView === 'workspace'
      ? isAr
        ? `${t.dashboard.workspaceTitle} ${profile?.fullName || ''}`.trim()
        : `${profile?.fullName || ''}'s ${t.dashboard.workspaceTitle}`
      : isAr
        ? `${t.dashboard.welcomeBack}، ${profile?.fullName || ''}`
        : `${t.dashboard.welcomeBack}, ${profile?.fullName || ''}`;

  return (
    <div className="space-y-4 sm:space-y-6">
      <section className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end justify-between gap-3.5 sm:gap-4 border-b border-line pb-4 sm:pb-5">
        <div className="space-y-1">
          <p className="text-xs text-ink-secondary">
            <span className="font-medium text-fire">{isClient ? t.roles.client : t.roles.freelancer}</span>
            <span className="mx-1.5 text-ink-muted" aria-hidden="true">·</span>
            <span className={isSleep ? 'text-warning' : 'text-brand font-medium'}>
              {isSleep ? t.modes.offline : t.modes.available}
            </span>
          </p>
          <h1 className="font-display text-[23px] sm:text-[26px] font-semibold tracking-tight text-ink">
            {greetingHeading}
          </h1>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActivePage('discover-projects')}
            className="inline-flex min-h-[42px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg sm:rounded-md bg-fire px-3.5 sm:px-4 py-2 text-xs font-semibold text-fire-contrast transition-colors hover:bg-fire-hover active:bg-fire-active whitespace-nowrap"
          >
            {isClient ? <Plus className="h-3.5 w-3.5" /> : <Compass className="h-3.5 w-3.5" />}
            <span>{isClient ? t.actions.newProject : t.nav.discoverProjects}</span>
          </button>
          <button
            type="button"
            onClick={() => setActivePage('tasks')}
            className="inline-flex min-h-[42px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg sm:rounded-md border border-line-strong bg-surface-subtle px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-hover whitespace-nowrap"
          >
            <CheckSquare className="h-3.5 w-3.5 text-brand" />
            <span>{t.actions.newTask}</span>
          </button>
        </div>
      </section>

      {/* Divided Navy Metric Strip — Clean 2x2 grid on mobile, 4-col row on desktop */}
      <section
        aria-label={t.dashboard.workspaceTitle}
        className="grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface lg:grid-cols-4"
      >
        {statusPills.map((metric, idx) => (
          <button
            key={metric.label}
            type="button"
            onClick={metric.onClick}
            className={`group flex flex-col gap-1 sm:gap-1.5 px-4 py-3.5 sm:px-5 sm:py-4 text-start transition-colors duration-150 hover:bg-surface-hover border-line ${
              idx < 2 ? 'border-b lg:border-b-0' : ''
            } ${idx % 2 === 0 ? 'border-e' : ''} ${idx < 3 ? 'lg:border-e' : 'lg:border-e-0'}`}
          >
            <span className="inline-flex items-center gap-1.5 sm:gap-2 text-[12px] font-medium text-ink-secondary group-hover:text-ink transition-colors min-w-0">
              <span className="shrink-0">{metric.icon}</span>
              <span className="truncate">{metric.label}</span>
            </span>
            <span className="font-mono text-xl sm:text-2xl font-semibold tabular-nums text-ink">
              {loading ? '—' : metric.value}
            </span>
          </button>
        ))}
      </section>

      {/* Elevated Lens AI Centerpiece */}
      <LensCenterpieceCommand
        value={quickLensInput}
        onChange={setQuickLensInput}
        onSubmit={handleQuickLens}
        onSelectChip={handleChipPrompt}
        placeholder={t.lens.placeholder}
        title={t.dashboard.lensHeroTitle}
        subtitle={t.dashboard.lensHeroSub}
        actionLabel={t.lensAi}
        chips={t.dashboard.lensQuickChips}
      />

      {/* Asymmetric 2-Column Workspace Layout */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* Active Engagements or Published Projects */}
          <section className="fw-glass-card rounded-lg overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-6 py-4">
              <h3 className="text-sm font-semibold text-ink">
                {isClient ? t.dashboard.publishedProjects : t.dashboard.activeProjects}
              </h3>
              <button
                type="button"
                onClick={() => setActivePage('my-projects')}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand transition-colors hover:text-brand-hover whitespace-nowrap"
              >
                <span>{t.dashboard.manageAll}</span>
                <ArrowUpRight className="h-3.5 w-3.5 rtl:-scale-x-100" />
              </button>
            </div>

            {isClient ? (
              (data?.publishedProjects ?? []).length === 0 ? (
                <EmptyStateMedallion
                  icon={<Briefcase className="h-5 w-5" />}
                  title={t.dashboard.emptyDataTitle}
                  description={t.dashboard.emptyClientProjects}
                  tone="brand"
                  action={
                    <button
                      type="button"
                      onClick={() => setActivePage('discover-projects')}
                      className="rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-contrast transition-colors hover:bg-brand-hover"
                    >
                      {t.actions.newProject}
                    </button>
                  }
                />
              ) : (
                <div className="divide-y divide-line">
                  {data?.publishedProjects.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 sm:gap-4 px-4 py-3.5 sm:px-6 sm:py-4 transition-colors hover:bg-surface-hover"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink truncate">{p.title}</p>
                        <p className="mt-0.5 text-xs text-ink-secondary">
                          {p.category} · {p.status} · {p.duration}
                        </p>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-ink shrink-0">
                        {formatBudget(p.budgetType, p.budgetMin, p.budgetMax)}
                      </span>
                    </div>
                  ))}
                </div>
              )
            ) : (data?.activeEngagements ?? []).length === 0 ? (
              <EmptyStateMedallion
                icon={<FolderKanban className="h-5 w-5" />}
                title={t.dashboard.emptyDataTitle}
                description={t.dashboard.emptyDataDesc}
                tone="brand"
                action={
                  <button
                    type="button"
                    onClick={() => setActivePage('discover-projects')}
                    className="rounded-md border border-line bg-panel px-4 py-2 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-hover"
                  >
                    {t.nav.discoverProjects}
                  </button>
                }
              />
            ) : (
              <div className="divide-y divide-line">
                {data?.activeEngagements.map((eng) => (
                  <div
                    key={eng.id}
                    className="flex items-center justify-between gap-3 sm:gap-4 px-4 py-3.5 sm:px-6 sm:py-4 transition-colors hover:bg-surface-hover"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">{eng.projectTitle}</p>
                      <p className="mt-0.5 text-xs text-ink-secondary truncate">
                        {eng.counterpart?.fullName || t.dashboard.workspaceLabel} · {eng.status}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="hidden sm:block h-1.5 w-24 overflow-hidden rounded-full bg-panel">
                        <div
                          className="h-full rounded-full bg-brand"
                          style={{ width: `${eng.progress}%` }}
                        />
                      </div>
                      <span className="font-mono text-xs tabular-nums text-ink">
                        {eng.progress}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Recommendations Section */}
          <section className="fw-glass-card rounded-lg overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-6 py-4">
              <h3 className="text-sm font-semibold text-ink">
                {isClient ? t.dashboard.recommendedFreelancers : t.dashboard.recommendedProjects}
              </h3>
              <button
                type="button"
                onClick={() =>
                  setActivePage(isClient ? 'find-freelancers' : 'discover-projects')
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-brand transition-colors hover:text-brand-hover whitespace-nowrap"
              >
                <span>{t.dashboard.exploreDirectory}</span>
                <ArrowUpRight className="h-3.5 w-3.5 rtl:-scale-x-100" />
              </button>
            </div>

            {isSleep ? (
              <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-7">
                <div className="flex items-center gap-3.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-warning/30 bg-warning-soft text-warning">
                    <Moon className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-medium text-ink">
                      {t.dashboard.recommendationsPaused}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      {t.dashboard.recommendationsPausedDesc}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => switchMode('work')}
                  className="rounded-md border border-line bg-panel px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-hover whitespace-nowrap"
                >
                  {t.modes.switchToWork}
                </button>
              </div>
            ) : isClient ? (
              (data?.recommendedFreelancers ?? []).length === 0 ? (
                <EmptyStateMedallion
                  icon={<Users className="h-5 w-5" />}
                  title={t.freelancers.emptyTitle}
                  description={t.dashboard.emptyFreelancers}
                />
              ) : (
                <div className="divide-y divide-line">
                  {data?.recommendedFreelancers.map((f) => (
                    <div
                      key={f.uid}
                      className="flex items-center justify-between gap-4 px-6 py-4 transition-colors hover:bg-surface-hover"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink truncate">{f.fullName}</p>
                        <p className="mt-0.5 text-xs text-ink-secondary truncate">
                          {f.title || t.dashboard.independentPro} ·{' '}
                          {(f.skills ?? []).slice(0, 3).join(', ') || t.dashboard.general}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActivePage('find-freelancers')}
                        className="text-xs font-medium text-brand hover:underline shrink-0"
                      >
                        {t.dashboard.inspect}
                      </button>
                    </div>
                  ))}
                </div>
              )
            ) : (data?.recommendedProjects ?? []).length === 0 ? (
              <EmptyStateMedallion
                icon={<Compass className="h-5 w-5" />}
                title={t.projects.emptyTitle}
                description={t.dashboard.emptyMatchedProjects}
              />
            ) : (
              <div className="divide-y divide-line">
                {data?.recommendedProjects.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-4 px-6 py-4 transition-colors hover:bg-surface-hover"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">{p.title}</p>
                      <p className="mt-0.5 text-xs text-ink-secondary">
                        {p.category} · {p.duration}
                        {p.matchScore ? ` · ${p.matchScore}% ${t.dashboard.skillOverlap}` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-ink shrink-0">
                      {formatBudget(p.budgetType, p.budgetMin, p.budgetMax)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Control & Timeline Rail (4 columns) */}
        <div className="lg:col-span-4 space-y-6">
          <section className="fw-glass-card rounded-lg p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-ink-secondary">
                {t.dashboard.operatingMode}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                  isSleep ? 'text-warning' : 'text-brand'
                }`}
              >
                {isSleep ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
                <span>{isSleep ? t.modes.sleep : t.modes.work}</span>
              </span>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
              {isSleep ? t.modes.sleepDesc : t.modes.workDesc}
            </p>
            <button
              type="button"
              onClick={() => switchMode(isSleep ? 'work' : 'sleep')}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-md border border-line bg-panel px-3.5 py-2.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-hover"
            >
              {isSleep ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{isSleep ? t.modes.switchToWork : t.modes.switchToSleep}</span>
            </button>
          </section>

          <section className="fw-glass-card rounded-lg overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <h3 className="text-sm font-semibold text-ink">{t.dashboard.upcomingDeadlines}</h3>
              <button
                type="button"
                onClick={() => setActivePage('tasks')}
                className="text-xs font-medium text-brand transition-colors hover:text-brand-hover"
              >
                {t.dashboard.tasksLink}
              </button>
            </div>
            {(data?.upcomingDeadlines ?? []).length === 0 ? (
              <EmptyStateMedallion
                icon={<CalendarClock className="h-4 w-4" />}
                title={t.dashboard.noDeadlines}
                description={t.dashboard.noDeadlinesDesc}
              />
            ) : (
              <div className="divide-y divide-line">
                {data?.upcomingDeadlines.map((task) => (
                  <div
                    key={task.id}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-surface-hover"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-ink truncate">{task.title}</p>
                      <p className="text-[11px] text-ink-secondary">
                        {task.status} · {task.priority}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-ink-muted shrink-0">
                      {task.dueDate}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="fw-glass-card rounded-lg overflow-hidden">
            <div className="border-b border-line px-5 py-3.5">
              <h3 className="text-sm font-semibold text-ink">{t.dashboard.recentActivity}</h3>
            </div>
            {(data?.recentActivity ?? []).length === 0 ? (
              <EmptyStateMedallion
                icon={<Activity className="h-4 w-4" />}
                title={t.dashboard.noActivity}
                description={t.dashboard.noActivityDesc}
              />
            ) : (
              <div className="divide-y divide-line">
                {data?.recentActivity.slice(0, 6).map((act) => (
                  <div
                    key={act.id}
                    className="px-5 py-3.5 transition-colors hover:bg-surface-hover"
                  >
                    <p className="text-xs text-ink">{act.summary}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                      {new Date(act.createdAt).toLocaleDateString(isAr ? 'ar-SA' : 'en-US')}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setActivePage('calendar')}
              className="fw-glass-card flex items-center gap-2 rounded-md px-3.5 py-3 text-xs font-medium text-ink hover:bg-surface-hover"
            >
              <Calendar className="h-3.5 w-3.5 text-brand shrink-0" />
              <span className="truncate">{t.nav.calendar}</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePage('integrations')}
              className="fw-glass-card flex items-center gap-2 rounded-md px-3.5 py-3 text-xs font-medium text-ink hover:bg-surface-hover"
            >
              <Briefcase className="h-3.5 w-3.5 text-fire shrink-0" />
              <span className="truncate">{t.dashboard.workspaceHub}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

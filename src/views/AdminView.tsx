import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import type { CategoryRecord, ProjectRecord, UserProfile } from '../types/app';

interface ReportRow {
  id: number;
  reporterUid: string;
  targetType: string;
  targetId: string;
  reason: string;
  details: string;
  status: string;
  createdAt: string;
}

interface ActivityRow {
  id: number;
  userUid: string;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  createdAt: string;
}

interface AdminOverview {
  analytics: {
    totalUsers: number;
    totalProjects: number;
    openProjects: number;
    totalProposals: number;
    totalEngagements: number;
    totalTasks: number;
    openReports: number;
  };
  users: UserProfile[];
  projects: ProjectRecord[];
  reports: ReportRow[];
  categories: CategoryRecord[];
  activityLogs: ActivityRow[];
}

interface OpsOverview {
  uptimeSeconds: number;
  memoryMb: { rss: number; heapUsed: number; heapTotal: number };
  database: { connected: boolean; latencyMs: number; error?: string };
  secrets: Record<string, boolean>;
  hosting: {
    httpsEnabled: boolean;
    domain: string;
    rateLimiting: {
      globalPerMin: number;
      aiPerMin: number;
      messagesPerMin: number;
      billingPerMin: number;
    };
  };
  emailConfigured: boolean;
  stripeConfigured: boolean;
  logs: Array<{
    id: string;
    ts: string;
    level: 'info' | 'warn' | 'error';
    category: string;
    message: string;
  }>;
  alerts: Array<{
    id: string;
    ts: string;
    severity: 'info' | 'warning' | 'critical';
    source: string;
    title: string;
    detail: string;
    acknowledged: boolean;
  }>;
  backups: Array<{
    id: string;
    createdAt: string;
    status: 'completed' | 'failed';
    checksumSha256?: string;
    totalRows: number;
    error?: string;
  }>;
}

type AdminTab = 'users' | 'projects' | 'reports' | 'categories' | 'activity' | 'ops';

export function AdminView() {
  const { profile, firebaseUser, pushToast, t } = useApp();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [ops, setOps] = useState<OpsOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<AdminTab>('users');

  // Add category form
  const [slug, setSlug] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [description, setDescription] = useState('');
  const [creatingCat, setCreatingCat] = useState(false);

  // Ops actions
  const [backupBusy, setBackupBusy] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);

  const isAdmin = profile?.role === 'admin';

  const loadOverview = useCallback(async () => {
    if (!firebaseUser || !isAdmin) return;
    setLoading(true);
    try {
      const [adminRes, opsRes] = await Promise.allSettled([
        apiRequest<AdminOverview>('/api/admin/overview'),
        apiRequest<OpsOverview>('/api/admin/ops/overview'),
      ]);
      if (adminRes.status === 'fulfilled') setOverview(adminRes.value);
      if (opsRes.status === 'fulfilled') setOps(opsRes.value);
      if (adminRes.status === 'rejected' && opsRes.status === 'rejected') {
        pushToast('Unable to load administration console.', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, isAdmin, pushToast]);

  useEffect(() => {
    if (isAdmin) loadOverview();
  }, [isAdmin, loadOverview]);

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-2xl rounded-lg border border-line bg-surface p-10 text-center">
        <ShieldAlert className="mx-auto h-7 w-7 text-danger" />
        <h2 className="mt-3 text-base font-semibold text-ink">{t.admin.title}</h2>
        <p className="mt-1.5 text-sm text-ink-secondary">{t.admin.denied}</p>
      </div>
    );
  }

  const updateUser = async (
    uid: string,
    patch: Partial<{ accountStatus: 'active' | 'suspended'; role: 'user' | 'admin' }>,
  ) => {
    try {
      await apiRequest(`/api/admin/users/${encodeURIComponent(uid)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      pushToast('User updated.', 'success');
      await loadOverview();
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Unable to update user.', 'error');
    }
  };

  const toggleProjectStatus = async (project: ProjectRecord) => {
    const nextStatus = project.status === 'open' ? 'closed' : 'open';
    try {
      await apiRequest(`/api/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      pushToast(`Project marked ${nextStatus}.`, 'success');
      await loadOverview();
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Unable to update project.', 'error');
    }
  };

  const updateReportStatus = async (id: number, status: string) => {
    try {
      await apiRequest(`/api/admin/reports/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      pushToast(`Report marked ${status}.`, 'success');
      await loadOverview();
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Unable to update report.', 'error');
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug.trim() || !nameEn.trim() || !nameAr.trim()) return;
    setCreatingCat(true);
    try {
      await apiRequest('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({
          slug: slug.trim().toLowerCase().replace(/\s+/g, '-'),
          nameEn: nameEn.trim(),
          nameAr: nameAr.trim(),
          description: description.trim(),
        }),
      });
      setSlug('');
      setNameEn('');
      setNameAr('');
      setDescription('');
      pushToast('Category created.', 'success');
      await loadOverview();
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Unable to create category.', 'error');
    } finally {
      setCreatingCat(false);
    }
  };

  const handleCreateBackup = async () => {
    setBackupBusy(true);
    try {
      const res = await apiRequest<{
        backup: { id: string; checksumSha256?: string; totalRows: number };
        snapshot?: Record<string, unknown>;
      }>('/api/admin/ops/backups', { method: 'POST' });
      if (res.snapshot) {
        const blob = new Blob([JSON.stringify(res.snapshot, null, 2)], {
          type: 'application/json',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${res.backup.id}.json`;
        a.click();
        URL.revokeObjectURL(url);
      }
      pushToast(`Backup ${res.backup.id} exported (${res.backup.totalRows} rows).`, 'success');
      await loadOverview();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Backup snapshot failed.', 'error');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleAckAlert = async (alertId: string) => {
    try {
      await apiRequest(`/api/admin/ops/alerts/${encodeURIComponent(alertId)}/ack`, {
        method: 'POST',
      });
      await loadOverview();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to acknowledge alert.', 'error');
    }
  };

  const handleTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailBusy(true);
    try {
      await apiRequest('/api/admin/emails/test', {
        method: 'POST',
        body: JSON.stringify({ to: emailTo.trim() || profile?.email }),
      });
      pushToast('Transactional test email sent.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to send email.', 'error');
    } finally {
      setEmailBusy(false);
    }
  };

  const analytics = overview?.analytics;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">{t.admin.title}</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Live Cloud Firestore oversight, moderation, backups, secrets status, and platform ops.
          </p>
        </div>
        <button
          type="button"
          onClick={loadOverview}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-hover transition-colors"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t.actions.refresh}</span>
        </button>
      </header>

      {/* Tabular analytics strip */}
      {analytics && (
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4 lg:grid-cols-7">
          {[
            ['Users', analytics.totalUsers],
            ['Projects', analytics.totalProjects],
            ['Open', analytics.openProjects],
            ['Proposals', analytics.totalProposals],
            ['Engagements', analytics.totalEngagements],
            ['Tasks', analytics.totalTasks],
            ['Open Reports', analytics.openReports],
          ].map(([label, value]) => (
            <div key={String(label)} className="bg-surface px-4 py-3.5">
              <p className="text-[11px] font-medium text-ink-muted">{label}</p>
              <p className="mt-1 font-mono text-lg font-semibold text-ink">{value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-line pb-2">
        {(
          [
            ['users', t.admin.users],
            ['projects', t.admin.projects],
            ['reports', t.admin.reports],
            ['categories', t.admin.categories],
            ['activity', t.admin.activity],
            ['ops', t.admin.ops],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
              tab === id
                ? 'bg-brand text-brand-contrast'
                : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* USERS TABLE */}
      {tab === 'users' && (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full text-start text-sm">
            <thead className="border-b border-line text-xs text-ink-muted">
              <tr>
                <th className="px-4 py-3 text-start font-medium">Member</th>
                <th className="px-4 py-3 text-start font-medium">Type</th>
                <th className="px-4 py-3 text-start font-medium">Role</th>
                <th className="px-4 py-3 text-start font-medium">Status</th>
                <th className="px-4 py-3 text-end font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(overview?.users ?? []).map((u) => (
                <tr key={u.uid} className="hover:bg-surface-hover">
                  <td className="px-4 py-3">
                    <p className="font-medium text-ink">{u.fullName}</p>
                    <p className="text-xs text-ink-muted">{u.email}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-secondary">{u.accountType}</td>
                  <td className="px-4 py-3 font-mono text-xs text-ink">{u.role}</td>
                  <td className="px-4 py-3 text-xs">
                    <span className={u.accountStatus === 'active' ? 'text-success' : 'text-danger'}>
                      {u.accountStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-end space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        updateUser(u.uid, {
                          accountStatus: u.accountStatus === 'active' ? 'suspended' : 'active',
                        })
                      }
                      className="rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-medium text-ink hover:bg-surface-hover"
                    >
                      {u.accountStatus === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateUser(u.uid, { role: u.role === 'admin' ? 'user' : 'admin' })
                      }
                      className="rounded-lg border border-brand-border bg-brand-soft px-2.5 py-1 text-xs font-medium text-brand hover:opacity-90"
                    >
                      {u.role === 'admin' ? 'Demote' : 'Make Admin'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* PROJECTS TABLE */}
      {tab === 'projects' && (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full text-start text-sm">
            <thead className="border-b border-line text-xs text-ink-muted">
              <tr>
                <th className="px-4 py-3 text-start font-medium">Project</th>
                <th className="px-4 py-3 text-start font-medium">Category</th>
                <th className="px-4 py-3 text-start font-medium">Status</th>
                <th className="px-4 py-3 text-end font-medium">Moderation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(overview?.projects ?? []).length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-xs text-ink-muted">
                    No projects in the database yet.
                  </td>
                </tr>
              ) : (
                (overview?.projects ?? []).map((p) => (
                  <tr key={p.id} className="hover:bg-surface-hover">
                    <td className="px-4 py-3 font-medium text-ink">{p.title}</td>
                    <td className="px-4 py-3 text-xs text-ink-secondary">{p.category}</td>
                    <td className="px-4 py-3 font-mono text-xs text-ink">{p.status}</td>
                    <td className="px-4 py-3 text-end">
                      <button
                        type="button"
                        onClick={() => toggleProjectStatus(p)}
                        className="rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-medium text-ink hover:bg-surface-hover"
                      >
                        {p.status === 'open' ? 'Close Listing' : 'Reopen'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* REPORTS QUEUE */}
      {tab === 'reports' && (
        <div className="rounded-lg border border-line bg-surface divide-y divide-line">
          {(overview?.reports ?? []).length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-ink-muted">No moderation reports.</p>
          ) : (
            (overview?.reports ?? []).map((r) => (
              <div key={r.id} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
                <div>
                  <p className="text-sm font-medium text-ink">
                    {r.targetType} #{r.targetId} · {r.reason}
                  </p>
                  {r.details && <p className="mt-1 text-xs text-ink-secondary">{r.details}</p>}
                  <p className="mt-1 font-mono text-[11px] text-ink-muted">
                    Status: {r.status} · {new Date(r.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {(['reviewed', 'resolved', 'dismissed'] as const).map((next) => (
                    <button
                      key={next}
                      type="button"
                      onClick={() => updateReportStatus(r.id, next)}
                      className="rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-medium text-ink hover:bg-surface-hover"
                    >
                      {next}
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* CATEGORIES */}
      {tab === 'categories' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_1fr]">
          <div className="rounded-lg border border-line bg-surface divide-y divide-line">
            {(overview?.categories ?? []).map((c) => (
              <div key={c.id} className="px-5 py-3.5">
                <p className="text-sm font-medium text-ink">
                  {c.nameEn} · {c.nameAr}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                  {c.slug} {c.description ? `· ${c.description}` : ''}
                </p>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddCategory}
            className="h-fit rounded-lg border border-line bg-surface p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-ink">Add Platform Category</h3>
            <input
              type="text"
              required
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="slug (e.g. cloud-security)"
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
            <input
              type="text"
              required
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              placeholder="English Name"
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
            <input
              type="text"
              required
              value={nameAr}
              onChange={(e) => setNameAr(e.target.value)}
              placeholder="الاسم بالعربية"
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description"
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
            <button
              type="submit"
              disabled={creatingCat}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-2 text-sm font-medium text-brand-contrast hover:bg-brand-hover disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{creatingCat ? 'Adding...' : 'Add Category'}</span>
            </button>
          </form>
        </div>
      )}

      {/* PLATFORM ACTIVITY */}
      {tab === 'activity' && (
        <div className="rounded-lg border border-line bg-surface divide-y divide-line">
          {(overview?.activityLogs ?? []).length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-ink-muted">No platform activity yet.</p>
          ) : (
            (overview?.activityLogs ?? []).map((log) => (
              <div key={log.id} className="flex items-center justify-between gap-4 px-5 py-3 text-xs">
                <div>
                  <span className="font-mono text-brand">{log.action}</span>
                  <span className="mx-2 text-ink-muted">·</span>
                  <span className="text-ink">{log.summary}</span>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-ink-muted">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* INFRASTRUCTURE, SECURITY, BACKUPS & EMAIL OPS */}
      {tab === 'ops' && ops && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <section className="rounded-lg border border-line bg-surface p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-ink">
                  <Database className="h-4 w-4 text-brand" />
                  <span>Firestore Health</span>
                </span>
                <span className={`font-mono text-xs ${ops.database.connected ? 'text-success' : 'text-danger'}`}>
                  {ops.database.connected ? `OK (${ops.database.latencyMs}ms)` : 'Unreachable'}
                </span>
              </div>
              {ops.database.error && (
                <p className="text-xs text-danger break-words">{ops.database.error}</p>
              )}
              <button
                type="button"
                disabled={backupBusy}
                onClick={handleCreateBackup}
                className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-brand px-3.5 py-2 text-xs font-medium text-brand-contrast hover:bg-brand-hover disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{backupBusy ? 'Creating Snapshot...' : 'Export JSON Backup'}</span>
              </button>
            </section>

            <section className="rounded-lg border border-line bg-surface p-5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                <Server className="h-4 w-4 text-brand" />
                <span>Hosting & Rate Limits</span>
              </div>
              <p className="font-mono text-xs text-ink-secondary">
                Domain: {ops.hosting.domain}
              </p>
              <p className="font-mono text-xs text-ink-secondary">
                Uptime: {ops.uptimeSeconds}s · RSS: {ops.memoryMb.rss} MB
              </p>
              <p className="text-[11px] text-ink-muted">
                Caps/min: Global {ops.hosting.rateLimiting.globalPerMin} · AI {ops.hosting.rateLimiting.aiPerMin} · Billing {ops.hosting.rateLimiting.billingPerMin}
              </p>
            </section>

            <section className="rounded-lg border border-line bg-surface p-5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                <Lock className="h-4 w-4 text-brand" />
                <span>Server-Side Secrets Inventory</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                {Object.entries(ops.secrets).map(([key, configured]) => (
                  <div key={key} className="flex items-center gap-1.5 font-mono">
                    {configured ? (
                      <CheckCircle2 className="h-3 w-3 text-success shrink-0" />
                    ) : (
                      <AlertTriangle className="h-3 w-3 text-warning shrink-0" />
                    )}
                    <span className="truncate text-ink-secondary">{key}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-lg border border-line bg-surface p-5 space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Mail className="h-4 w-4 text-brand" />
                <span>Transactional Email Verification</span>
              </h3>
              <form onSubmit={handleTestEmail} className="flex gap-2">
                <input
                  type="email"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder={profile?.email || 'recipient@domain.com'}
                  className="flex-1 rounded-md border border-line bg-input px-3 py-2 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={emailBusy}
                  className="rounded-md bg-brand px-3.5 py-2 text-xs font-medium text-brand-contrast hover:bg-brand-hover disabled:opacity-50"
                >
                  {emailBusy ? 'Sending...' : 'Send Test'}
                </button>
              </form>
            </section>

            <section className="rounded-lg border border-line bg-surface p-5 space-y-2.5">
              <h3 className="text-sm font-semibold text-ink">Active Alerts ({ops.alerts.length})</h3>
              {ops.alerts.length === 0 ? (
                <p className="text-xs text-ink-muted">No active operational alerts.</p>
              ) : (
                <div className="max-h-40 overflow-y-auto space-y-2">
                  {ops.alerts.slice(0, 8).map((a) => (
                    <div
                      key={a.id}
                      className="flex items-start justify-between gap-2 rounded-md border border-line bg-panel px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-ink">{a.title}</p>
                        <p className="text-[11px] text-ink-secondary truncate">{a.detail}</p>
                      </div>
                      {!a.acknowledged && (
                        <button
                          type="button"
                          onClick={() => handleAckAlert(a.id)}
                          className="shrink-0 rounded-lg border border-line bg-surface px-2 py-1 text-[11px] text-ink hover:bg-surface-hover"
                        >
                          Ack
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

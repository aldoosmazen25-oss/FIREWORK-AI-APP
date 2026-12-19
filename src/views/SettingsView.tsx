import React, { useEffect, useState } from 'react';
import {
  Bell,
  Cookie,
  FileText,
  LogOut,
  MailX,
  Moon,
  Palette,
  Plus,
  Shield,
  Sliders,
  Sun,
  Trash2,
  User,
} from 'lucide-react';
import { LensSymbol } from '../components/BrandIcons';
import { useApp, type ThemeSetting } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import { openCookiePreferencesDialog } from '../lib/consent';
import {
  DEFAULT_USER_PREFERENCES,
  type PortfolioItem,
  type UserPreferences,
  type WorkHistoryItem,
} from '../db/schema';
import type { UserProfile } from '../types/app';
import type { AccountType, AvailabilityStatus } from '../utils/domain';

type SettingsSection = 'account' | 'appearance' | 'preferences' | 'notifications' | 'privacy' | 'ai';

export function SettingsView() {
  const {
    firebaseUser,
    profile,
    profileSyncError,
    refreshProfile,
    setAuthModalOpen,
    handleSwitchGoogleAccount,
    handleSignOut,
    theme,
    setTheme,
    language,
    setLanguage,
    switchMode,
    setActivePage,
    pushToast,
    t,
  } = useApp();

  const isAr = language === 'ar';
  const [section, setSection] = useState<SettingsSection>('account');
  const [saving, setSaving] = useState(false);

  // Privacy: Personal Data Deletion & Marketing Unsubscribe state
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteReceipt, setDeleteReceipt] = useState<string | null>(null);
  const [unsubBusy, setUnsubBusy] = useState(false);

  // Profile fields
  const [fullName, setFullName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('freelancer');
  const [title, setTitle] = useState('');
  const [bio, setBio] = useState('');
  const [country, setCountry] = useState('');
  const [availability, setAvailability] = useState<AvailabilityStatus>('available');
  const [experienceLevel, setExperienceLevel] = useState('mid');
  const [hourlyRate, setHourlyRate] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [website, setWebsite] = useState('');
  const [github, setGithub] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [workHistory, setWorkHistory] = useState<WorkHistoryItem[]>([]);

  // Quick add portfolio / work history
  const [newPortTitle, setNewPortTitle] = useState('');
  const [newPortUrl, setNewPortUrl] = useState('');
  const [newPortDesc, setNewPortDesc] = useState('');
  const [newWorkRole, setNewWorkRole] = useState('');
  const [newWorkOrg, setNewWorkOrg] = useState('');
  const [newWorkPeriod, setNewWorkPeriod] = useState('');

  // Preferences
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);

  useEffect(() => {
    if (!profile) {
      setFullName(firebaseUser?.displayName || '');
      setAccountType('freelancer');
      setTitle('');
      setBio('');
      setCountry('');
      setAvailability('available');
      setExperienceLevel('mid');
      setHourlyRate('');
      setSkillsText('');
      setWebsite('');
      setGithub('');
      setLinkedin('');
      setPortfolio([]);
      setWorkHistory([]);
      setPrefs(DEFAULT_USER_PREFERENCES);
      return;
    }
    setFullName(profile.fullName || '');
    setAccountType(profile.accountType || 'freelancer');
    setTitle(profile.title || '');
    setBio(profile.bio || '');
    setCountry(profile.country || '');
    setAvailability(profile.availability || 'available');
    setExperienceLevel(profile.experienceLevel || 'mid');
    setHourlyRate(profile.hourlyRate ? String(profile.hourlyRate) : '');
    setSkillsText((profile.skills || []).join(', '));
    setWebsite(profile.socialLinks?.website || '');
    setGithub(profile.socialLinks?.github || '');
    setLinkedin(profile.socialLinks?.linkedin || '');
    setPortfolio(profile.portfolio || []);
    setWorkHistory(profile.workHistory || []);
    if (profile.preferences) {
      setPrefs(profile.preferences);
    }
  }, [profile, firebaseUser?.uid, firebaseUser?.displayName]);

  const saveProfile = async (patch: Record<string, unknown>, successMsg = 'Settings saved.') => {
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    setSaving(true);
    try {
      await apiRequest<{ user: UserProfile }>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      await refreshProfile();
      pushToast(successMsg, 'success');
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Unable to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedSkills = skillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    await saveProfile(
      {
        fullName: fullName.trim() || profile?.fullName,
        accountType,
        title: title.trim(),
        bio: bio.trim(),
        country: country.trim(),
        availability,
        experienceLevel,
        hourlyRate: hourlyRate.trim() ? Number(hourlyRate) : null,
        skills: parsedSkills,
        socialLinks: {
          website: website.trim() || undefined,
          github: github.trim() || undefined,
          linkedin: linkedin.trim() || undefined,
        },
        portfolio,
        workHistory,
        onboardingCompleted: true,
      },
      'Account profile updated.',
    );
  };

  const updatePref = async <K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    if (firebaseUser) {
      await saveProfile({ preferences: { [key]: value } }, 'Preference updated.');
    }
  };

  const handleMarketingUnsubscribe = async () => {
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    setUnsubBusy(true);
    try {
      await apiRequest<{ ok: boolean }>('/api/privacy/unsubscribe', {
        method: 'POST',
      });
      setPrefs((prev) => ({ ...prev, marketingEmails: false }));
      await refreshProfile();
      pushToast(
        isAr
          ? 'تم إلغاء اشتراكك في الرسائل الاختيارية بنجاح.'
          : 'You have been unsubscribed from optional emails.',
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذّر تحديث تفضيل البريد حالياً.'
            : 'Unable to update email preference right now.',
        'error',
      );
    } finally {
      setUnsubBusy(false);
    }
  };

  const handleDataDeletionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    if (!deleteConfirmed) {
      pushToast(
        isAr
          ? 'يرجى تأكيد رغبتك في إرسال طلب حذف البيانات.'
          : 'Please confirm that you want to submit a data deletion request.',
        'warning',
      );
      return;
    }
    setDeleteBusy(true);
    try {
      const res = await apiRequest<{ referenceId?: string; requestId?: string }>(
        '/api/privacy/deletion-request',
        {
          method: 'POST',
          body: JSON.stringify({ reason: deleteReason.trim(), confirmed: true }),
        },
      );
      const refCode = res.referenceId || res.requestId || 'DEL-LOGGED';
      setDeleteReceipt(refCode);
      setDeleteReason('');
      setDeleteConfirmed(false);
      pushToast(
        isAr
          ? `تم تسجيل طلب حذف بياناتك بنجاح (رقم المرجع: ${refCode}).`
          : `Personal data deletion request submitted (Ref: ${refCode}).`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذّر تسجيل طلب حذف البيانات.'
            : 'Unable to submit data deletion request.',
        'error',
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  const navItems: Array<{ id: SettingsSection; label: string; icon: React.ReactNode }> = [
    { id: 'account', label: t.settings.account, icon: <User className="h-4 w-4" /> },
    { id: 'appearance', label: t.settings.appearance, icon: <Palette className="h-4 w-4" /> },
    { id: 'preferences', label: t.settings.preferences, icon: <Sliders className="h-4 w-4" /> },
    { id: 'notifications', label: t.settings.notifications, icon: <Bell className="h-4 w-4" /> },
    { id: 'privacy', label: t.settings.privacy, icon: <Shield className="h-4 w-4" /> },
    { id: 'ai', label: t.settings.ai, icon: <LensSymbol className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-ink">
          {t.settings.title}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Manage your Firework AI profile, theme, bilingual interface, privacy, and Lens AI controls.
        </p>
      </header>

      {/* macOS System Settings 2-pane layout (horizontal tab strip on mobile/tablet) */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-[240px_1fr]">
        <aside className="h-fit rounded-lg border border-line bg-surface p-1.5 sm:p-2">
          <nav className="fw-no-scrollbar flex gap-1 overflow-x-auto lg:flex-col lg:space-y-0.5 lg:gap-0 lg:overflow-x-visible">
            {navItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex shrink-0 lg:w-full items-center gap-2 rounded-md border px-3 py-2.5 text-xs sm:text-sm font-medium whitespace-nowrap transition-colors min-h-[42px] ${
                    active
                      ? 'border-brand-border bg-brand-soft text-ink'
                      : 'border-transparent text-ink-secondary hover:bg-surface-hover hover:text-ink'
                  }`}
                >
                  <span
                    className={
                      active
                        ? 'text-brand'
                        : item.id === 'ai'
                          ? 'text-fire'
                          : 'text-ink-muted'
                    }
                  >
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {firebaseUser && (
            <div className="mt-2 hidden lg:block space-y-1 border-t border-line pt-2">
              <button
                type="button"
                onClick={() => void handleSwitchGoogleAccount()}
                className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-hover hover:text-ink transition-colors"
              >
                <User className="h-3.5 w-3.5 text-brand" />
                <span>{language === 'ar' ? 'تبديل حساب Google' : 'Switch Google Account'}</span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-sm font-medium text-danger hover:bg-danger-soft transition-colors"
              >
                <LogOut className="h-4 w-4" />
                <span>{t.actions.signOut}</span>
              </button>
            </div>
          )}
        </aside>

        <section className="rounded-lg border border-line bg-surface p-4 sm:p-6">
          {/* ACCOUNT & PROFILE */}
          {section === 'account' &&
            (!firebaseUser ? (
              <div className="py-8 text-center">
                <p className="text-sm text-ink-secondary">
                  Sign in to configure your professional profile, portfolio, and skills.
                </p>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="mt-4 rounded-md bg-fire px-4 py-2 text-sm font-semibold text-fire-contrast hover:bg-fire-hover transition-colors"
                >
                  {language === 'ar' ? 'تسجيل الدخول' : 'Sign In'}
                </button>
              </div>
            ) : (
              <form onSubmit={handleAccountSubmit} className="space-y-6">
                <div>
                  <h2 className="text-base font-semibold text-ink">
                    {t.settings.account}
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    {profile?.email || firebaseUser.email} · Role: {profile?.role || 'user'} · UID:{' '}
                    <span className="font-mono text-ink-muted">{firebaseUser.uid}</span>
                  </p>
                  {profileSyncError && (
                    <p className="mt-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs text-warning">
                      {profileSyncError}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-ink-secondary">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-secondary">
                      Account Type
                    </label>
                    <select
                      value={accountType}
                      onChange={(e) => setAccountType(e.target.value as AccountType)}
                      className="mt-1 w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                    >
                      <option value="freelancer">{t.roles.freelancer}</option>
                      <option value="client">{t.roles.client}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-secondary">
                      Professional Title
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Senior Full-Stack Engineer"
                      className="mt-1 w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-secondary">
                      Country / Timezone
                    </label>
                    <input
                      type="text"
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      placeholder="e.g. Saudi Arabia / Remote"
                      className="mt-1 w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-secondary">
                      Availability
                    </label>
                    <select
                      value={availability}
                      onChange={(e) => setAvailability(e.target.value as AvailabilityStatus)}
                      className="mt-1 w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                    >
                      <option value="available">{t.modes.available}</option>
                      <option value="busy">{t.modes.busy}</option>
                      <option value="offline">{t.modes.offline}</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-ink-secondary">
                        Experience
                      </label>
                      <select
                        value={experienceLevel}
                        onChange={(e) => setExperienceLevel(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                      >
                        <option value="junior">Junior</option>
                        <option value="mid">Mid-level</option>
                        <option value="senior">Senior</option>
                        <option value="lead">Lead / Principal</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-secondary">
                        Hourly Rate (USD)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={hourlyRate}
                        onChange={(e) => setHourlyRate(e.target.value)}
                        placeholder="75"
                        className="mt-1 w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink-secondary">
                    Bio & Expertise Summary
                  </label>
                  <textarea
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Concise overview of your focus areas and delivery track record..."
                    className="mt-1 w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink-secondary">
                    Skills (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={skillsText}
                    onChange={(e) => setSkillsText(e.target.value)}
                    placeholder="React, TypeScript, PostgreSQL, UI Architecture"
                    className="mt-1 w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    type="url"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="Website URL"
                    className="rounded-lg border border-line bg-input px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                  />
                  <input
                    type="url"
                    value={github}
                    onChange={(e) => setGithub(e.target.value)}
                    placeholder="GitHub URL"
                    className="rounded-lg border border-line bg-input px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                  />
                  <input
                    type="url"
                    value={linkedin}
                    onChange={(e) => setLinkedin(e.target.value)}
                    placeholder="LinkedIn URL"
                    className="rounded-lg border border-line bg-input px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                  />
                </div>

                {/* Portfolio Editor */}
                <div className="border-t border-line pt-5 space-y-3">
                  <h3 className="text-sm font-semibold text-ink">
                    Portfolio Items ({portfolio.length})
                  </h3>
                  {portfolio.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-3 rounded-md bg-input px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink">
                          {item.title}
                        </p>
                        <p className="text-xs text-ink-muted">{item.description}</p>
                        {item.url && <p className="text-[11px] text-brand">{item.url}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => setPortfolio((prev) => prev.filter((p) => p.id !== item.id))}
                        className="rounded-lg p-1 text-ink-muted hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      value={newPortTitle}
                      onChange={(e) => setNewPortTitle(e.target.value)}
                      placeholder="Project title"
                      className="rounded-lg border border-line bg-input px-3 py-1.5 text-xs text-ink"
                    />
                    <input
                      type="url"
                      value={newPortUrl}
                      onChange={(e) => setNewPortUrl(e.target.value)}
                      placeholder="https://case-study..."
                      className="rounded-lg border border-line bg-input px-3 py-1.5 text-xs text-ink"
                    />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newPortDesc}
                        onChange={(e) => setNewPortDesc(e.target.value)}
                        placeholder="Short outcome"
                        className="min-w-0 flex-1 rounded-lg border border-line bg-input px-3 py-1.5 text-xs text-ink"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newPortTitle.trim()) return;
                          setPortfolio((prev) => [
                            ...prev,
                            {
                              id: String(Date.now()),
                              title: newPortTitle.trim(),
                              url: newPortUrl.trim(),
                              description: newPortDesc.trim(),
                              category: 'general',
                              year: String(new Date().getFullYear()),
                            },
                          ]);
                          setNewPortTitle('');
                          setNewPortUrl('');
                          setNewPortDesc('');
                        }}
                        className="inline-flex items-center rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Work History Editor */}
                <div className="border-t border-line pt-5 space-y-3">
                  <h3 className="text-sm font-semibold text-ink">
                    Work History ({workHistory.length})
                  </h3>
                  {workHistory.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-3 rounded-md bg-input px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink">
                          {item.role} · {item.company}
                        </p>
                        <p className="text-[11px] text-ink-muted">{item.period}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setWorkHistory((prev) => prev.filter((w) => w.id !== item.id))}
                        className="rounded-lg p-1 text-ink-muted hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      value={newWorkRole}
                      onChange={(e) => setNewWorkRole(e.target.value)}
                      placeholder="Role"
                      className="rounded-lg border border-line bg-input px-3 py-1.5 text-xs text-ink"
                    />
                    <input
                      type="text"
                      value={newWorkOrg}
                      onChange={(e) => setNewWorkOrg(e.target.value)}
                      placeholder="Organization"
                      className="rounded-lg border border-line bg-input px-3 py-1.5 text-xs text-ink"
                    />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newWorkPeriod}
                        onChange={(e) => setNewWorkPeriod(e.target.value)}
                        placeholder="2023 - Present"
                        className="min-w-0 flex-1 rounded-lg border border-line bg-input px-3 py-1.5 text-xs text-ink"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newWorkRole.trim() || !newWorkOrg.trim()) return;
                          setWorkHistory((prev) => [
                            ...prev,
                            {
                              id: String(Date.now()),
                              role: newWorkRole.trim(),
                              company: newWorkOrg.trim(),
                              period: newWorkPeriod.trim(),
                              summary: '',
                            },
                          ]);
                          setNewWorkRole('');
                          setNewWorkOrg('');
                          setNewWorkPeriod('');
                        }}
                        className="inline-flex items-center rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-brand px-5 py-2 text-sm font-medium text-brand-contrast hover:bg-brand-hover disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : t.actions.save}
                  </button>
                </div>
              </form>
            ))}

          {/* APPEARANCE */}
          {section === 'appearance' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  {t.settings.appearance}
                </h2>
                <p className="mt-1 text-xs text-ink-secondary">
                  Choose between Light, Dark, or macOS System appearance and interface density.
                </p>
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-ink-secondary">
                  Theme Mode
                </label>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 max-w-md">
                  {(['light', 'dark', 'system'] as ThemeSetting[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setTheme(mode)}
                      className={`flex items-center justify-center gap-2 rounded-md border px-3 py-2.5 text-sm font-medium transition-colors ${
                        theme === mode
                          ? 'border-brand bg-brand text-brand-contrast'
                          : 'border-line text-ink hover:bg-panel dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      {mode === 'light' && <Sun className="h-4 w-4" />}
                      {mode === 'dark' && <Moon className="h-4 w-4" />}
                      <span>
                        {mode === 'light'
                          ? t.settings.light
                          : mode === 'dark'
                            ? t.settings.dark
                            : t.settings.system}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-ink-secondary">
                  Interface Density
                </label>
                <div className="grid grid-cols-2 gap-2.5 max-w-sm">
                  {(['comfortable', 'compact'] as const).map((density) => (
                    <button
                      key={density}
                      type="button"
                      onClick={() => updatePref('density', density)}
                      className={`rounded-md border px-3 py-2.5 text-sm font-medium transition-colors ${
                        prefs.density === density
                          ? 'border-brand bg-brand text-brand-contrast'
                          : 'border-line text-ink hover:bg-panel dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      {density === 'comfortable' ? t.settings.comfortable : t.settings.compact}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* PREFERENCES & MODES */}
          {section === 'preferences' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  {t.settings.preferences}
                </h2>
                <p className="mt-1 text-xs text-ink-secondary">
                  Switch between English (LTR) and Arabic (RTL), and manage Work Mode / Sleep Mode behavior.
                </p>
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-ink-secondary">
                  Display Language & Layout Direction
                </label>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 max-w-sm">
                  <button
                    type="button"
                    onClick={() => setLanguage('en')}
                    className={`rounded-md border px-4 py-2.5 text-sm font-medium transition-colors ${
                      language === 'en'
                        ? 'border-brand bg-brand text-brand-contrast'
                        : 'border-line text-ink'
                    }`}
                  >
                    {t.settings.english} (LTR)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLanguage('ar')}
                    className={`rounded-md border px-4 py-2.5 text-sm font-medium transition-colors ${
                      language === 'ar'
                        ? 'border-brand bg-brand text-brand-contrast'
                        : 'border-line text-ink'
                    }`}
                  >
                    {t.settings.arabic} (RTL)
                  </button>
                </div>
              </div>

              <div className="border-t border-line pt-5 space-y-3">
                <h3 className="text-sm font-semibold text-ink">
                  Operating Mode
                </h3>
                <p className="text-xs text-ink-secondary">
                  Current mode: {profile?.mode === 'sleep' ? t.modes.sleep : t.modes.work}
                </p>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => switchMode('work')}
                    className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                      profile?.mode !== 'sleep'
                        ? 'bg-brand text-brand-contrast'
                        : 'border border-line text-ink'
                    }`}
                  >
                    {t.modes.work}
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('sleep')}
                    className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                      profile?.mode === 'sleep'
                        ? 'bg-brand text-brand-contrast'
                        : 'border border-line text-ink'
                    }`}
                  >
                    {t.modes.sleep}
                  </button>
                </div>
                <label className="flex items-center gap-3 pt-2 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={prefs.sleepModeMuteNonEssential}
                    onChange={(e) => updatePref('sleepModeMuteNonEssential', e.target.checked)}
                    className="h-4 w-4 accent-brand"
                  />
                  <span>Mute nonessential notifications automatically in Sleep Mode</span>
                </label>
              </div>
            </div>
          )}

          {/* NOTIFICATIONS */}
          {section === 'notifications' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  {t.settings.notifications}
                </h2>
                <p className="mt-1 text-xs text-ink-secondary">
                  Control which categories deliver real-time alerts to your account.
                </p>
              </div>
              <div className="divide-y divide-line">
                {(
                  [
                    ['notifyMessages', 'Direct Messages', 'Alerts when clients or freelancers message you'],
                    ['notifyProposals', 'Proposal Decisions', 'Alerts when proposals are submitted, reviewed, or accepted'],
                    ['notifyProjects', 'Project Milestones', 'Updates on active engagement deliverables'],
                    ['notifyDeadlines', 'Upcoming Deadlines', 'Reminders for tasks and milestone due dates'],
                    ['notifyAi', 'Lens AI Action Alerts', 'Notifications for automated assistant actions and briefs'],
                  ] as const
                ).map(([key, label, desc]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between gap-4 py-3.5 cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-medium text-ink">{label}</p>
                      <p className="text-xs text-ink-secondary">{desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs[key]}
                      onChange={(e) => updatePref(key, e.target.checked)}
                      className="h-4 w-4 accent-brand"
                    />
                  </label>
                ))}
                <div className="py-3.5 space-y-2.5">
                  <label className="flex items-center justify-between gap-4 cursor-pointer">
                    <div>
                      <p className="text-sm font-medium text-ink">
                        {isAr
                          ? 'التحديثات والرسائل الاختيارية عبر البريد'
                          : 'Optional Product Updates & Tips (Email)'}
                      </p>
                      <p className="text-xs text-ink-secondary">
                        {isAr
                          ? 'معطّلة افتراضياً. تتضمن كل رسالة اختيارية رابط إلغاء اشتراك مباشر.'
                          : 'Off by default. Every optional email includes a direct one-click unsubscribe link.'}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(prefs.marketingEmails)}
                      onChange={(e) => updatePref('marketingEmails', e.target.checked)}
                      className="h-4 w-4 accent-brand"
                    />
                  </label>
                  {Boolean(prefs.marketingEmails) && firebaseUser && (
                    <button
                      type="button"
                      disabled={unsubBusy}
                      onClick={handleMarketingUnsubscribe}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink disabled:opacity-50"
                    >
                      <MailX className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {unsubBusy
                          ? isAr
                            ? 'جاري إلغاء الاشتراك...'
                            : 'Unsubscribing...'
                          : isAr
                            ? 'إلغاء الاشتراك الفوري من الرسائل الاختيارية'
                            : 'Unsubscribe immediately from optional emails'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* PRIVACY */}
          {section === 'privacy' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  {t.settings.privacy}
                </h2>
                <p className="mt-1 text-xs text-ink-secondary">
                  {isAr
                    ? 'تحكّم في ظهور ملفك، تفضيلات الكوكيز، وحقوقك في إدارة أو حذف بياناتك الشخصية.'
                    : 'Manage how your profile appears, control cookie preferences, and exercise your personal data rights.'}
                </p>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary">
                    {isAr ? 'خصوصية الملف الشخصي' : 'Profile Visibility'}
                  </label>
                  <select
                    value={prefs.profileVisibility}
                    onChange={(e) =>
                      updatePref(
                        'profileVisibility',
                        e.target.value as UserPreferences['profileVisibility'],
                      )
                    }
                    className="mt-1 max-w-xs w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink"
                  >
                    <option value="public">
                      {isAr ? 'عام داخل فايروورك AI' : 'Public across Firework AI'}
                    </option>
                    <option value="members">
                      {isAr ? 'مرئي للأعضاء المسجّلين فقط' : 'Visible to signed-in members'}
                    </option>
                    <option value="private">
                      {isAr ? 'خاص (مخفي عن الدليل)' : 'Private (hidden from directory)'}
                    </option>
                  </select>
                </div>
                <label className="flex items-center gap-3 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={prefs.discoverable}
                    onChange={(e) => updatePref('discoverable', e.target.checked)}
                    className="h-4 w-4 accent-brand"
                  />
                  <span>
                    {isAr
                      ? 'السماح بالظهور في مطابقة المهارات واقتراحات لينز AI'
                      : 'Allow discovery via skill matching and Lens AI recommendations'}
                  </span>
                </label>
              </div>

              {/* How Your Data Is Used & Cookie Controls */}
              <div className="rounded-md border border-line bg-panel/60 p-4 space-y-3">
                <h3 className="text-sm font-semibold text-ink">
                  {isAr ? 'كيف نستخدم بياناتك وتفضيلات الكوكيز' : 'Data Usage & Cookie Preferences'}
                </h3>
                <p className="text-xs leading-relaxed text-ink-secondary">
                  {isAr
                    ? 'تُستخدم بيانات حسابك حصراً لتشغيل ملفك المهني والمشاريع والعروض ومساعد لينز AI وأمان الحساب. لا توجد أدوات تتبع إعلانية مخفية، ولا نبيع بيانات المستخدمين أبداً.'
                    : 'Your account data is used strictly to run your professional profile, projects, proposals, Lens AI workspace, and account security. No hidden advertising trackers are loaded, and user data is never sold.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openCookiePreferencesDialog()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-hover"
                  >
                    <Cookie className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                    <span>{isAr ? 'إدارة تفضيلات الكوكيز' : 'Manage Cookie Preferences'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePage('privacy')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-hover"
                  >
                    <FileText className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                    <span>{isAr ? 'عرض السياسات والدعم الفني' : 'View Policies & Support'}</span>
                  </button>
                </div>
              </div>

              {/* Personal Data Deletion Request */}
              <div className="rounded-md border border-danger/30 bg-danger-soft/40 p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <Trash2 className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
                  <div>
                    <h3 className="text-sm font-semibold text-ink">
                      {isAr ? 'طلب حذف البيانات الشخصية' : 'Request Personal Data Deletion'}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                      {isAr
                        ? 'يمكنك إرسال طلب رسمي لحذف بيانات ملفك الشخصي ومحتواك المرتبط بحسابك. ستتلقى رقم مرجعي فوري لمتابعة الطلب.'
                        : 'Submit a verified request to erase your profile and associated personal records. You will receive an immediate tracking reference.'}
                    </p>
                  </div>
                </div>

                {deleteReceipt ? (
                  <div
                    role="status"
                    className="rounded-lg border border-success/30 bg-success-soft px-3.5 py-2.5 text-xs text-success"
                  >
                    {isAr
                      ? `تم استلام طلب حذف بياناتك بنجاح. الرقم المرجعي: ${deleteReceipt}`
                      : `Your personal data deletion request has been logged. Reference: ${deleteReceipt}`}
                  </div>
                ) : firebaseUser ? (
                  <form onSubmit={handleDataDeletionRequest} className="space-y-3">
                    <div>
                      <label
                        htmlFor="settings-delete-reason"
                        className="block text-xs font-medium text-ink-secondary mb-1"
                      >
                        {isAr ? 'سبب الطلب (اختياري)' : 'Reason (optional)'}
                      </label>
                      <input
                        id="settings-delete-reason"
                        type="text"
                        value={deleteReason}
                        onChange={(e) => setDeleteReason(e.target.value)}
                        placeholder={
                          isAr
                            ? 'مثال: لم أعد أستخدم المنصة...'
                            : 'e.g., No longer using the platform...'
                        }
                        className="w-full rounded-lg border border-line bg-input px-3 py-2 text-xs text-ink"
                      />
                    </div>
                    <label className="flex items-start gap-2.5 text-xs text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={deleteConfirmed}
                        onChange={(e) => setDeleteConfirmed(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
                      />
                      <span>
                        {isAr
                          ? 'أؤكد رغبتي في تقديم طلب حذف بياناتي الشخصية المرتبطة بهذا الحساب.'
                          : 'I confirm that I want to submit a request to delete personal data linked to this account.'}
                      </span>
                    </label>
                    <button
                      type="submit"
                      disabled={deleteBusy || !deleteConfirmed}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-danger/40 bg-danger px-3.5 py-2 text-xs font-semibold text-fire-contrast transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {deleteBusy
                          ? isAr
                            ? 'جاري إرسال الطلب...'
                            : 'Submitting request...'
                          : isAr
                            ? 'إرسال طلب حذف البيانات'
                            : 'Submit Data Deletion Request'}
                      </span>
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-brand-contrast hover:bg-brand-hover"
                  >
                    {isAr ? 'سجّل الدخول لتقديم طلب الحذف' : 'Sign in to submit a deletion request'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* LENS AI SETTINGS */}
          {section === 'ai' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  {t.settings.ai}
                </h2>
                <p className="mt-1 text-xs text-ink-secondary">
                  Configure how Lens AI communicates and accesses your workspace context.
                </p>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary">
                    Response Style
                  </label>
                  <select
                    value={prefs.aiResponseStyle}
                    onChange={(e) =>
                      updatePref(
                        'aiResponseStyle',
                        e.target.value as UserPreferences['aiResponseStyle'],
                      )
                    }
                    className="mt-1 max-w-xs w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink"
                  >
                    <option value="concise">Concise (direct bullet answers)</option>
                    <option value="detailed">Detailed (structured breakdowns)</option>
                    <option value="technical">Technical (architecture & specs)</option>
                  </select>
                </div>
                <label className="flex items-center gap-3 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={prefs.aiUseContext}
                    onChange={(e) => updatePref('aiUseContext', e.target.checked)}
                    className="h-4 w-4 accent-brand"
                  />
                  <span>Allow Lens AI to query my active projects, tasks, and profile via database tools</span>
                </label>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

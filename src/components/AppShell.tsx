import React, { useEffect, useState } from 'react';
import {
  Bell,
  Bookmark,
  Bot,
  Briefcase,
  Calculator,
  Calendar,
  CheckSquare,
  Compass,
  CreditCard,
  FileText,
  FolderKanban,
  Globe,
  Home,
  Layers,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Radar,
  Search,
  Settings,
  Shield,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useMobileKeyboard } from '../hooks/useMobileKeyboard';
import type { PageId } from '../types/app';
import { FireworkLogo, LensSymbol } from './BrandIcons';
import { FrostedBackdrop } from './FrostedBackdrop';
import { LensPanel } from './LensPanel';
import {
  LEGAL_TAB_EVENT,
  openCookiePreferencesDialog,
  type LegalTabId,
} from '../lib/consent';

interface AppShellProps {
  children: React.ReactNode;
}

interface NavItem {
  id: PageId;
  label: string;
  icon: React.ReactNode;
  badge?: number;
}

interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

export function AppShell({ children }: AppShellProps) {
  const {
    profile,
    firebaseUser,
    authReady,
    activePage,
    setActivePage,
    sidebarCollapsed,
    setSidebarCollapsed,
    setCommandOpen,
    setAuthModalOpen,
    lensDrawerOpen,
    setLensDrawerOpen,
    resolvedTheme,
    setTheme,
    language,
    setLanguage,
    unreadNotifications,
    switchMode,
    handleSignOut,
    t,
    toasts,
    dismissToast,
  } = useApp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { isKeyboardOpen } = useMobileKeyboard();

  const isSleep = profile?.mode === 'sleep';
  const isAr = language === 'ar';
  const isLensPage = activePage === 'lens';

  const navGroups: NavGroup[] = [
    {
      id: 'workspace',
      label: isAr ? 'مساحة العمل' : 'Workspace',
      items: [
        { id: 'home', label: t.nav.home, icon: <Home className="h-4 w-4" /> },
        { id: 'workspace', label: t.nav.workspace, icon: <FolderKanban className="h-4 w-4" /> },
        { id: 'professional-profile', label: t.nav.professionalProfile, icon: <UserCheck className="h-4 w-4" /> },
        { id: 'my-projects', label: t.nav.myProjects, icon: <Briefcase className="h-4 w-4" /> },
        { id: 'tasks', label: t.nav.tasks, icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'calendar', label: t.nav.calendar, icon: <Calendar className="h-4 w-4" /> },
        { id: 'saved', label: t.nav.saved, icon: <Bookmark className="h-4 w-4" /> },
      ],
    },
    {
      id: 'marketplace',
      label: isAr ? 'السوق' : 'Marketplace',
      items: [
        { id: 'discover-projects', label: t.nav.discoverProjects, icon: <Compass className="h-4 w-4" /> },
        { id: 'find-freelancers', label: t.nav.findFreelancers, icon: <Users className="h-4 w-4" /> },
      ],
    },
    {
      id: 'intelligence',
      label: isAr ? 'الذكاء والتواصل' : 'Intelligence & Comms',
      items: [
        { id: 'lens', label: t.nav.lens, icon: <LensSymbol className="h-4 w-4 text-fire" /> },
        { id: 'project-intelligence', label: t.nav.projectIntelligence, icon: <Radar className="h-4 w-4" /> },
        { id: 'smart-pricing', label: t.nav.smartPricing, icon: <Calculator className="h-4 w-4" /> },
        { id: 'messages', label: t.nav.messages, icon: <MessageSquare className="h-4 w-4" /> },
        {
          id: 'notifications',
          label: t.nav.notifications,
          icon: <Bell className="h-4 w-4" />,
          badge: unreadNotifications > 0 ? unreadNotifications : undefined,
        },
        { id: 'integrations', label: t.nav.integrations, icon: <Layers className="h-4 w-4" /> },
      ],
    },
    {
      id: 'system',
      label: isAr ? 'النظام' : 'System',
      items: [
        { id: 'billing', label: t.nav.billing, icon: <CreditCard className="h-4 w-4" /> },
        { id: 'privacy', label: t.nav.privacy, icon: <FileText className="h-4 w-4" /> },
        { id: 'settings', label: t.nav.settings, icon: <Settings className="h-4 w-4" /> },
        ...(profile?.role === 'admin'
          ? [{ id: 'admin' as PageId, label: t.nav.admin, icon: <Shield className="h-4 w-4" /> }]
          : []),
      ],
    },
  ];

  const allNavItems = navGroups.flatMap((g) => g.items);
  const currentGroup = navGroups.find((g) => g.items.some((i) => i.id === activePage));
  const currentTitle = allNavItems.find((i) => i.id === activePage)?.label ?? t.brand;

  useEffect(() => {
    if (!lensDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLensDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lensDrawerOpen, setLensDrawerOpen]);

  const navigate = (id: PageId) => {
    setActivePage(id);
    setMobileMenuOpen(false);
  };

  const navigateLegal = (tab: LegalTabId) => {
    setActivePage('privacy');
    setMobileMenuOpen(false);
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent<LegalTabId>(LEGAL_TAB_EVENT, { detail: tab }));
    }, 60);
  };

  // Exactly THREE primary mobile bottom navigation destinations
  const mobileBottomItems: Array<{
    id: PageId;
    label: string;
    icon: React.ReactNode;
    isActive: boolean;
  }> = [
    {
      id: 'home',
      label: isAr ? 'الرئيسية' : 'Home',
      icon: <Home className="h-[21px] w-[21px]" />,
      isActive: activePage === 'home' || activePage === 'workspace',
    },
    {
      id: 'lens',
      label: isAr ? 'لينز AI' : 'Lens AI',
      icon: <Bot className="h-[21px] w-[21px]" />,
      isActive: activePage === 'lens',
    },
    {
      id: 'my-projects',
      label: isAr ? 'المشاريع' : 'Projects',
      icon: <FolderKanban className="h-[21px] w-[21px]" />,
      isActive:
        activePage === 'my-projects' ||
        activePage === 'discover-projects' ||
        activePage === 'tasks' ||
        activePage === 'project-intelligence',
    },
  ];

  const primaryBottomIds = new Set<PageId>(['home', 'lens', 'my-projects']);

  const renderSidebarNav = (collapsed: boolean, options?: { excludePrimaryMobile?: boolean }) => (
    <nav className="fw-nav-scroll fw-touch-scroll flex-1 overflow-y-auto px-3 py-4 space-y-5">
      {navGroups.map((group) => {
        const items = options?.excludePrimaryMobile
          ? group.items.filter((item) => !primaryBottomIds.has(item.id))
          : group.items;
        if (items.length === 0) return null;
        return (
          <div key={group.id} className="space-y-1">
            {!collapsed && (
              <div className="px-2.5 pb-1 text-[11px] font-medium tracking-wide text-nav-muted/80">
                {group.label}
              </div>
            )}
            <div className="space-y-0.5">
              {items.map((item) => {
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    title={collapsed ? item.label : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={`group relative flex w-full items-center rounded-md border px-2.5 text-[13px] transition-colors duration-150 whitespace-nowrap ${
                      options?.excludePrimaryMobile ? 'min-h-[44px] py-2.5 text-[14px]' : 'py-2'
                    } ${
                      active
                        ? 'border-[#00D6A0]/30 bg-[#151F2D] text-[#00D6A0] font-medium'
                        : 'border-transparent text-nav-muted hover:bg-[#111925] hover:text-nav-ink'
                    } ${collapsed ? 'justify-center px-0' : 'justify-between'}`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`shrink-0 transition-colors ${
                          active
                            ? 'text-[#00D6A0]'
                            : item.id === 'lens'
                              ? 'text-[#FF3B30]'
                              : 'text-nav-muted group-hover:text-nav-ink'
                        }`}
                      >
                        {item.icon}
                      </span>
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!collapsed && item.badge !== undefined && (
                      <span className="rounded border border-[#FF3B30]/40 bg-[#FF3B30]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums text-[#FF3B30]">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="fw-ambient-canvas flex min-h-screen w-full text-ink">
      {/* Keyboard Accessibility Skip Link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-[80] focus:rounded-md focus:bg-brand focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-brand-contrast"
      >
        {isAr ? 'الانتقال إلى المحتوى الرئيسي' : 'Skip to main content'}
      </a>

      {/* Persistent Midnight Navy (#080D16) Desktop Navigation Sidebar */}
      <aside
        aria-label="Primary navigation"
        className={`hidden md:flex flex-col shrink-0 bg-nav-bg text-nav-ink border-e border-nav-border sticky top-0 h-screen transition-[width] duration-150 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[248px]'
        }`}
      >
        <div className="flex h-14 items-center justify-between px-4 border-b border-nav-border">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="flex items-center gap-2.5 min-w-0 text-start text-nav-ink transition-opacity hover:opacity-90"
          >
            <FireworkLogo className="h-6 w-6 shrink-0 text-nav-ink" />
            {!sidebarCollapsed && (
              <span className="font-display text-sm font-semibold tracking-tight text-nav-ink whitespace-nowrap truncate">
                {t.brand}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="rounded-md p-1.5 text-nav-muted transition-colors duration-150 hover:bg-nav-hover hover:text-nav-ink shrink-0"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Signature Minimal Brand Rule: Fire Red (#FF3B30) + Hyper Jade (#00D6A0) */}
        <div className="flex h-[2px] w-full shrink-0 bg-[#1E2B3D]" aria-hidden="true">
          <div className="h-full w-1/2 bg-[#FF3B30]" />
          <div className="h-full w-1/2 bg-[#00D6A0]" />
        </div>

        {renderSidebarNav(sidebarCollapsed)}

        {/* Persistent Work / Sleep Mode Control on Dark Surface (#111925) */}
        <div className="border-t border-nav-border p-3 bg-nav-bg">
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => switchMode(isSleep ? 'work' : 'sleep')}
              aria-label={isSleep ? t.modes.switchToWork : t.modes.switchToSleep}
              title={isSleep ? t.modes.sleep : t.modes.work}
              className={`flex h-9 w-full items-center justify-center rounded-md border border-nav-border bg-nav-surface text-xs transition-colors ${
                isSleep ? 'text-[#EAB308]' : 'text-[#00D6A0]'
              }`}
            >
              {isSleep ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] px-0.5">
                <span className="font-medium text-nav-muted">
                  {isSleep ? t.modes.sleep : t.modes.work}
                </span>
                <span className={isSleep ? 'text-[#EAB308]' : 'text-[#00D6A0]'}>
                  {isSleep
                    ? isAr
                      ? 'متوقف'
                      : 'Paused'
                    : isAr
                      ? 'نشط'
                      : 'Active'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1 rounded-md border border-nav-border bg-nav-surface p-0.5">
                <button
                  type="button"
                  onClick={() => switchMode('work')}
                  className={`rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    !isSleep
                      ? 'bg-[#1B2737] text-[#00D6A0]'
                      : 'text-nav-muted hover:text-nav-ink'
                  }`}
                >
                  {isAr ? 'العمل' : 'Work'}
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('sleep')}
                  className={`rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    isSleep
                      ? 'bg-[#1B2737] text-[#EAB308]'
                      : 'text-nav-muted hover:text-nav-ink'
                  }`}
                >
                  {isAr ? 'السكون' : 'Sleep'}
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col bg-canvas">
        {/* Dedicated Compact Mobile Header (< 768px) */}
        <header className="fw-glass-chrome md:hidden sticky top-0 z-30 pt-safe border-b border-nav-border text-nav-ink">
          <div className="flex h-[52px] items-center justify-between gap-2 px-2.5">
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label={isAr ? 'فتح قائمة التنقل' : 'Open navigation menu'}
                className="fw-tap flex items-center justify-center rounded-lg text-nav-ink hover:bg-nav-hover active:bg-nav-active shrink-0 transition-colors"
              >
                <Menu className="h-[22px] w-[22px]" />
              </button>
              <button
                type="button"
                onClick={() => navigate('home')}
                className="flex items-center gap-2 min-w-0 px-1 py-1 text-start"
              >
                <FireworkLogo className="h-[22px] w-[22px] shrink-0 text-nav-ink" />
                <span className="font-display text-[15px] font-semibold tracking-tight text-nav-ink whitespace-nowrap truncate">
                  {t.brand}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                aria-label={isAr ? 'بحث' : 'Search'}
                className="fw-tap flex items-center justify-center rounded-lg text-nav-muted hover:bg-nav-hover hover:text-nav-ink transition-colors"
              >
                <Search className="h-[19px] w-[19px]" />
              </button>

              <button
                type="button"
                onClick={() => navigate('notifications')}
                aria-label={isAr ? 'الإشعارات' : 'Notifications'}
                className="fw-tap relative flex items-center justify-center rounded-lg text-nav-muted hover:bg-nav-hover hover:text-nav-ink transition-colors"
              >
                <Bell className="h-[19px] w-[19px]" />
                {unreadNotifications > 0 && (
                  <span className="absolute end-2.5 top-2.5 h-2 w-2 rounded-full bg-fire" />
                )}
              </button>

              {!authReady ? (
                <div
                  aria-hidden="true"
                  className="mx-1 h-8 w-8 rounded-full border border-nav-border bg-nav-surface animate-pulse shrink-0"
                />
              ) : firebaseUser ? (
                <button
                  type="button"
                  onClick={() => navigate('settings')}
                  aria-label={isAr ? 'إعدادات الحساب' : 'Account settings'}
                  className="fw-tap flex items-center justify-center rounded-lg shrink-0"
                >
                  {profile?.photoUrl || firebaseUser.photoURL ? (
                    <img
                      src={profile?.photoUrl || firebaseUser.photoURL || ''}
                      alt={
                        isAr
                          ? `صورة حساب ${profile?.fullName || firebaseUser.displayName || 'المستخدم'}`
                          : `Profile photo of ${profile?.fullName || firebaseUser.displayName || 'User'}`
                      }
                      referrerPolicy="no-referrer"
                      className="h-7 w-7 rounded-full border border-nav-border object-cover"
                    />
                  ) : (
                    <span className="flex h-7 w-7 items-center justify-center rounded-full border border-nav-border bg-nav-surface text-xs font-semibold text-nav-ink">
                      {(profile?.fullName || firebaseUser.displayName || firebaseUser.email || 'U')
                        .charAt(0)
                        .toUpperCase()}
                    </span>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="ms-1 h-9 rounded-lg bg-fire px-3 text-xs font-semibold text-fire-contrast hover:bg-fire-hover active:bg-fire-active whitespace-nowrap shrink-0 transition-colors"
                >
                  {isAr ? 'دخول' : 'Sign In'}
                </button>
              )}
            </div>
          </div>
          {/* Signature Brand Accent Hairline */}
          <div className="flex h-[2px] w-full bg-[#1E2B3D]" aria-hidden="true">
            <div className="h-full w-1/2 bg-[#FF3B30]" />
            <div className="h-full w-1/2 bg-[#00D6A0]" />
          </div>
        </header>

        {/* Minimal Utility Top Navigation Bar — Desktop Only (Unchanged) */}
        <header className="fw-glass-header-desktop hidden md:flex sticky top-0 z-30 h-14 items-center justify-between gap-3 border-b border-line px-4 lg:px-8">
          <div className="flex items-center gap-2.5 min-w-0 shrink">
            <div className="flex items-center gap-2 min-w-0 text-sm">
              {currentGroup && (
                <>
                  <span className="text-ink-muted whitespace-nowrap">
                    {currentGroup.label}
                  </span>
                  <span className="text-line-strong" aria-hidden="true">/</span>
                </>
              )}
              <h1 className="font-display text-[15px] font-semibold text-ink whitespace-nowrap truncate">
                {currentTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Open global search and command center"
              className="inline-flex items-center justify-between gap-3 w-[220px] lg:w-[270px] rounded-md border border-line bg-input px-3 py-1.5 text-xs text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Search className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                <span className="truncate">{t.actions.searchPlaceholder}</span>
              </span>
              <kbd
                dir="ltr"
                className="shrink-0 rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] leading-none text-ink-secondary"
              >
                {t.actions.commandShortcut}
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setLensDrawerOpen(!lensDrawerOpen)}
              aria-label="Toggle Lens AI assistant"
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                lensDrawerOpen
                  ? 'border-fire bg-fire text-fire-contrast'
                  : 'border-fire-border bg-fire-soft text-fire hover:bg-fire hover:text-fire-contrast'
              }`}
            >
              <LensSymbol className="h-3.5 w-3.5" />
              <span>{t.lensAi}</span>
            </button>

            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'ar' : 'en')}
              aria-label={language === 'en' ? 'Switch to Arabic' : 'Switch to English'}
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink whitespace-nowrap shrink-0"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{language === 'en' ? 'AR' : 'EN'}</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              aria-label={resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink shrink-0"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => navigate('notifications')}
              aria-label="Open notifications"
              className="relative inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink shrink-0"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 && (
                <span className="absolute end-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-fire" />
              )}
            </button>

            {!authReady ? (
              <div
                aria-hidden="true"
                className="h-8 w-20 rounded-md border border-line bg-panel animate-pulse shrink-0"
              />
            ) : firebaseUser ? (
              <button
                type="button"
                onClick={() => navigate('settings')}
                aria-label="Open account settings"
                className="flex h-8 items-center gap-2 rounded-md border border-line bg-surface ps-1.5 pe-2.5 transition-colors hover:border-line-strong hover:bg-surface-hover shrink-0"
              >
                {profile?.photoUrl || firebaseUser.photoURL ? (
                  <img
                    src={profile?.photoUrl || firebaseUser.photoURL || ''}
                    alt={
                      isAr
                        ? `صورة حساب ${profile?.fullName || firebaseUser.displayName || 'المستخدم'}`
                        : `Profile photo of ${profile?.fullName || firebaseUser.displayName || 'User'}`
                    }
                    referrerPolicy="no-referrer"
                    className="h-5 w-5 rounded-sm object-cover"
                  />
                ) : (
                  <span className="flex h-5 w-5 items-center justify-center rounded-sm bg-nav-bg text-[11px] font-semibold text-nav-ink">
                    {(profile?.fullName || firebaseUser.displayName || firebaseUser.email || 'U')
                      .charAt(0)
                      .toUpperCase()}
                  </span>
                )}
                <span className="hidden lg:inline max-w-[110px] truncate text-xs font-medium text-ink">
                  {profile?.fullName || firebaseUser.displayName || firebaseUser.email}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="h-8 rounded-md bg-fire px-3.5 text-xs font-semibold text-fire-contrast transition-colors hover:bg-fire-hover active:bg-fire-active whitespace-nowrap shrink-0"
              >
                {isAr ? 'تسجيل الدخول' : 'Sign In'}
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main
          id="main-content"
          tabIndex={-1}
          className={
            isLensPage
              ? 'mx-auto w-full max-w-[1320px] flex-1 p-0 md:px-4 md:py-6 lg:px-8 lg:py-8 focus:outline-none'
              : 'mx-auto w-full max-w-[1320px] flex-1 px-4 pt-4 pb-6 md:px-4 md:py-6 lg:px-8 lg:py-8 focus:outline-none'
          }
        >
          {children}
        </main>

        {/* Restrained Policies & Support Footer (hidden on mobile Lens AI chat so chat owns full viewport) */}
        <footer
          aria-label={isAr ? 'روابط السياسات والدعم' : 'Policies and support links'}
          className={`${
            isLensPage ? 'hidden md:block ' : ''
          }border-t border-line bg-panel px-4 pt-4 pb-[calc(76px+env(safe-area-inset-bottom,0px))] md:pb-4 lg:px-8`}
        >
          <div className="mx-auto flex w-full max-w-[1320px] flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
            <span className="font-medium text-ink-secondary">
              {isAr
                ? 'فايروورك AI · منصة عمل حر وإنتاجية موحدة'
                : 'Firework AI · Unified workspace and freelancing platform'}
            </span>
            <nav
              aria-label={isAr ? 'السياسات والدعم الفني' : 'Legal and support navigation'}
              className="flex flex-wrap items-center gap-x-4 gap-y-2"
            >
              <button
                type="button"
                onClick={() => navigateLegal('privacy')}
                className="transition-colors hover:text-ink underline-offset-4 hover:underline"
              >
                {isAr ? 'سياسة الخصوصية' : 'Privacy Policy'}
              </button>
              <button
                type="button"
                onClick={() => navigateLegal('terms')}
                className="transition-colors hover:text-ink underline-offset-4 hover:underline"
              >
                {isAr ? 'شروط الاستخدام' : 'Terms of Use'}
              </button>
              <button
                type="button"
                onClick={() => openCookiePreferencesDialog()}
                className="transition-colors hover:text-ink underline-offset-4 hover:underline"
              >
                {isAr ? 'تفضيلات الكوكيز' : 'Cookie Preferences'}
              </button>
              <button
                type="button"
                onClick={() => navigateLegal('support')}
                className="transition-colors hover:text-ink underline-offset-4 hover:underline"
              >
                {isAr ? 'الدعم الفني' : 'Technical Support'}
              </button>
              <a
                href="mailto:aldoosmazen25@gmail.com"
                className="font-mono text-[11px] text-ink-secondary transition-colors hover:text-brand underline-offset-4 hover:underline"
              >
                aldoosmazen25@gmail.com
              </a>
            </nav>
          </div>
        </footer>
      </div>

      {/* Dedicated Mobile Fixed Bottom Navigation Bar — Exactly 3 Primary Items */}
      {!isKeyboardOpen && (
        <nav
          aria-label={isAr ? 'التنقل السريع' : 'Primary mobile navigation'}
          className="fw-bottom-nav fw-glass-chrome md:hidden fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-nav-border"
        >
          {mobileBottomItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              aria-current={item.isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 px-2 min-h-[58px] transition-colors duration-150 ${
                item.isActive
                  ? 'text-brand'
                  : 'text-nav-muted hover:text-nav-ink active:text-nav-ink'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-0 inset-x-5 h-[2px] rounded-b transition-opacity duration-150 ${
                  item.isActive ? 'bg-brand opacity-100' : 'opacity-0'
                }`}
              />
              <span className="flex items-center justify-center">{item.icon}</span>
              <span className="text-[11px] font-medium leading-none whitespace-nowrap">
                {item.label}
              </span>
            </button>
          ))}
        </nav>
      )}

      {/* Mobile Secondary Navigation Slide-In Drawer — Right in RTL, Left in LTR */}
      <FrostedBackdrop
        open={mobileMenuOpen}
        variant="drawer"
        intensity="standard"
        className="md:hidden"
        onDismiss={() => setMobileMenuOpen(false)}
        ariaLabel={isAr ? 'القائمة الجانبية' : 'Navigation menu'}
      >
        <div className="flex w-[84vw] max-w-[320px] flex-col h-full bg-nav-bg text-nav-ink border-e border-nav-border pt-safe pb-safe shadow-2xl">
            {/* Drawer Header */}
            <div className="flex h-[54px] shrink-0 items-center justify-between px-4 border-b border-nav-border">
              <div className="flex items-center gap-2.5 min-w-0">
                <FireworkLogo className="h-6 w-6 shrink-0 text-nav-ink" />
                <span className="font-display text-[15px] font-semibold text-nav-ink truncate">
                  {t.brand}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={isAr ? 'إغلاق القائمة' : 'Close navigation menu'}
                className="fw-tap flex items-center justify-center rounded-lg text-nav-muted hover:bg-nav-hover hover:text-nav-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex h-[2px] w-full shrink-0 bg-[#1E2B3D]" aria-hidden="true">
              <div className="h-full w-1/2 bg-[#FF3B30]" />
              <div className="h-full w-1/2 bg-[#00D6A0]" />
            </div>

            {/* Account Summary Section */}
            <div className="shrink-0 border-b border-nav-border bg-nav-surface/70 px-4 py-3.5">
              {firebaseUser ? (
                <div className="flex items-center gap-3 min-w-0">
                  {profile?.photoUrl || firebaseUser.photoURL ? (
                    <img
                      src={profile?.photoUrl || firebaseUser.photoURL || ''}
                      alt={profile?.fullName || firebaseUser.displayName || 'User'}
                      referrerPolicy="no-referrer"
                      className="h-10 w-10 rounded-full border border-nav-border object-cover shrink-0"
                    />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-nav-border bg-nav-bg text-sm font-semibold text-nav-ink">
                      {(profile?.fullName || firebaseUser.displayName || firebaseUser.email || 'U')
                        .charAt(0)
                        .toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-nav-ink">
                      {profile?.fullName || firebaseUser.displayName || (isAr ? 'مستخدم' : 'Member')}
                    </p>
                    <p className="truncate text-xs text-nav-muted">
                      {firebaseUser.email}
                    </p>
                    <p className="mt-0.5 text-[11px] text-nav-muted">
                      <span className="text-fire font-medium">
                        {profile?.accountType === 'client' ? t.roles.client : t.roles.freelancer}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span className={isSleep ? 'text-warning' : 'text-brand'}>
                        {isSleep ? t.modes.sleep : t.modes.work}
                      </span>
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-nav-ink">
                      {isAr ? 'مرحباً بك' : 'Welcome'}
                    </p>
                    <p className="text-xs text-nav-muted">
                      {isAr ? 'سجّل الدخول لحفظ مشاريعك ومحادثاتك' : 'Sign in to sync your workspace'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setAuthModalOpen(true);
                    }}
                    className="h-9 shrink-0 rounded-lg bg-fire px-3.5 text-xs font-semibold text-fire-contrast hover:bg-fire-hover"
                  >
                    {isAr ? 'دخول' : 'Sign In'}
                  </button>
                </div>
              )}
            </div>

            {/* All Secondary Navigation Destinations */}
            {renderSidebarNav(false, { excludePrimaryMobile: true })}

            {/* Utility Controls & Account Actions */}
            <div className="shrink-0 border-t border-nav-border p-3 space-y-2 bg-nav-bg">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLanguage(language === 'en' ? 'ar' : 'en')}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-nav-border bg-nav-surface px-3 py-2 text-xs font-medium text-nav-ink hover:bg-nav-hover"
                >
                  <Globe className="h-4 w-4 text-brand" />
                  <span>{language === 'en' ? 'العربية' : 'English'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-nav-border bg-nav-surface px-3 py-2 text-xs font-medium text-nav-ink hover:bg-nav-hover"
                >
                  {resolvedTheme === 'dark' ? (
                    <Sun className="h-4 w-4 text-warning" />
                  ) : (
                    <Moon className="h-4 w-4 text-nav-muted" />
                  )}
                  <span>{resolvedTheme === 'dark' ? t.settings.light : t.settings.dark}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => switchMode(isSleep ? 'work' : 'sleep')}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-nav-border bg-nav-surface px-2.5 py-2 text-xs font-medium hover:bg-nav-hover ${
                    isSleep ? 'text-brand' : 'text-warning'
                  } ${firebaseUser ? '' : 'col-span-2'}`}
                >
                  {isSleep ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                  <span className="truncate">
                    {isSleep ? (isAr ? 'وضع العمل' : 'Work Mode') : isAr ? 'وضع السكون' : 'Sleep Mode'}
                  </span>
                </button>
                {firebaseUser && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      void handleSignOut();
                    }}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-fire-border bg-fire-soft px-2.5 py-2 text-xs font-medium text-fire hover:bg-fire hover:text-fire-contrast transition-colors"
                  >
                    <LogOut className="h-4 w-4 rtl:-scale-x-100" />
                    <span className="truncate">{t.actions.signOut}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
      </FrostedBackdrop>

      {/* Subtle Frosted Backdrop behind Floating Lens AI Quick Panel across all viewports */}
      <FrostedBackdrop
        open={lensDrawerOpen && activePage !== 'lens'}
        variant="panel"
        intensity="subtle"
        zIndexClass="z-[45]"
        onDismiss={() => setLensDrawerOpen(false)}
        lockScroll={false}
      />

      {/* Contextual Floating Lens AI Assistant Panel (full-screen sheet on mobile, floating popover on desktop) */}
      {lensDrawerOpen && activePage !== 'lens' && (
        <div
          aria-label="Lens AI Quick Assistant"
          className="fixed inset-0 z-[48] flex flex-col bg-surface pt-safe pb-safe overflow-hidden md:glass-popover md:inset-auto md:bottom-5 md:end-5 md:h-[540px] md:max-h-[82vh] md:w-[400px] md:max-w-[calc(100vw-2rem)] md:rounded-lg md:pt-0 md:pb-0"
        >
          <LensPanel
            key={firebaseUser?.uid ?? 'guest'}
            compact
            onClose={() => setLensDrawerOpen(false)}
          />
        </div>
      )}

      {/* Toast Notifications Stack (positioned above mobile bottom nav bar) */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className={`fixed z-[70] flex flex-col gap-2 inset-x-4 md:inset-x-auto md:bottom-5 md:start-5 md:max-w-sm ${
            isKeyboardOpen
              ? 'bottom-3'
              : 'bottom-[calc(72px+env(safe-area-inset-bottom,0px))]'
          }`}
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="glass-popover flex items-center justify-between gap-3 rounded-lg px-4 py-3 text-xs"
            >
              <span
                className={
                  toast.tone === 'error'
                    ? 'text-danger font-medium'
                    : toast.tone === 'success'
                      ? 'text-success font-medium'
                      : toast.tone === 'warning'
                        ? 'text-warning font-medium'
                        : 'text-ink'
                }
              >
                {toast.message}
              </span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="shrink-0 p-1 text-ink-muted hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

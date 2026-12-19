import React, { Suspense, lazy } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AppProvider, useApp } from './context/AppContext';
import { AppShell } from './components/AppShell';
import { AuthModal } from './components/AuthModal';
import { CommandPalette } from './components/CommandPalette';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { DashboardView } from './views/DashboardView';
import { isProtectedPage } from './lib/auth-state';

// Code-split secondary workspace views for fast initial bundle loading
const ProjectsMarketplaceView = lazy(() =>
  import('./views/ProjectsMarketplaceView').then((m) => ({ default: m.ProjectsMarketplaceView })),
);
const FreelancersView = lazy(() =>
  import('./views/FreelancersView').then((m) => ({ default: m.FreelancersView })),
);
const MyProjectsView = lazy(() =>
  import('./views/MyProjectsView').then((m) => ({ default: m.MyProjectsView })),
);
const TasksView = lazy(() =>
  import('./views/TasksView').then((m) => ({ default: m.TasksView })),
);
const MessagesView = lazy(() =>
  import('./views/MessagesView').then((m) => ({ default: m.MessagesView })),
);
const LensAiView = lazy(() =>
  import('./views/LensAiView').then((m) => ({ default: m.LensAiView })),
);
const WorkspaceHubView = lazy(() =>
  import('./views/WorkspaceHubView').then((m) => ({ default: m.WorkspaceHubView })),
);
const SavedItemsView = lazy(() =>
  import('./views/SavedAndNotificationsView').then((m) => ({ default: m.SavedItemsView })),
);
const NotificationsView = lazy(() =>
  import('./views/SavedAndNotificationsView').then((m) => ({ default: m.NotificationsView })),
);
const SettingsView = lazy(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const AdminView = lazy(() =>
  import('./views/AdminView').then((m) => ({ default: m.AdminView })),
);
const BillingView = lazy(() =>
  import('./views/BillingView').then((m) => ({ default: m.BillingView })),
);
const PrivacyPolicyView = lazy(() =>
  import('./views/PrivacyPolicyView').then((m) => ({ default: m.PrivacyPolicyView })),
);
const ProfessionalProfileView = lazy(() =>
  import('./views/ProfessionalProfileView').then((m) => ({ default: m.ProfessionalProfileView })),
);
const ProjectIntelligenceView = lazy(() =>
  import('./views/ProjectIntelligenceView').then((m) => ({ default: m.ProjectIntelligenceView })),
);
const SmartPricingView = lazy(() =>
  import('./views/SmartPricingView').then((m) => ({ default: m.SmartPricingView })),
);

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected interface error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
          <div className="max-w-md rounded-lg border border-line bg-surface p-6 text-center">
            <h1 className="text-base font-semibold text-ink">
              Something went wrong
            </h1>
            <p className="mt-2 text-xs text-ink-secondary">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="mt-4 rounded-md bg-brand px-4 py-2 text-sm font-medium text-brand-contrast hover:bg-brand-hover transition-colors"
            >
              Reload View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ViewLoadingFallback() {
  return (
    <div className="space-y-4 py-4" aria-busy="true">
      <div className="h-28 rounded-lg border border-line bg-surface animate-pulse" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="h-44 rounded-lg border border-line bg-surface animate-pulse" />
        <div className="h-44 rounded-lg border border-line bg-surface animate-pulse" />
      </div>
    </div>
  );
}

function ActivePageRouter() {
  const { activePage, authReady, firebaseUser } = useApp();
  const sessionKey = firebaseUser?.uid ?? 'guest';

  // Protected routes wait for Firebase Auth initialization before rendering sign-in gates
  if (!authReady && isProtectedPage(activePage)) {
    return <ViewLoadingFallback />;
  }

  const renderPage = () => {
    switch (activePage) {
      case 'home':
        return <DashboardView modeView="home" />;
      case 'workspace':
        return <DashboardView modeView="workspace" />;
      case 'discover-projects':
        return <ProjectsMarketplaceView />;
      case 'find-freelancers':
        return <FreelancersView />;
      case 'my-projects':
        return <MyProjectsView />;
      case 'messages':
        return <MessagesView />;
      case 'tasks':
        return <TasksView initialMode="list" />;
      case 'calendar':
        return <TasksView initialMode="calendar" />;
      case 'saved':
        return <SavedItemsView />;
      case 'lens':
        return <LensAiView />;
      case 'integrations':
        return <WorkspaceHubView />;
      case 'notifications':
        return <NotificationsView />;
      case 'billing':
        return <BillingView />;
      case 'privacy':
        return <PrivacyPolicyView />;
      case 'settings':
        return <SettingsView />;
      case 'professional-profile':
        return <ProfessionalProfileView />;
      case 'project-intelligence':
        return <ProjectIntelligenceView />;
      case 'smart-pricing':
        return <SmartPricingView />;
      case 'admin':
        return <AdminView />;
      default:
        return <DashboardView modeView="home" />;
    }
  };

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={`${sessionKey}:${activePage}`}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -2 }}
        transition={{ duration: 0.14, ease: 'easeOut' }}
      >
        <Suspense fallback={<ViewLoadingFallback />}>{renderPage()}</Suspense>
      </motion.div>
    </AnimatePresence>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <AppProvider>
          <AppShell>
            <ActivePageRouter />
          </AppShell>
          <AuthModal />
          <CommandPalette />
          <CookieConsentBanner />
        </AppProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}

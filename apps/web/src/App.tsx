import { Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import { Layout } from './components/Shared/Layout';
import { LoginPage } from './components/Auth/LoginPage';
import { ErrorBoundary } from './components/Shared/ErrorBoundary';
import { ModeProvider, useMode } from './modes/ModeContext';
import { routesForMode } from './modes/routeTable';

// Member pages keep their original eager imports — the member experience is
// byte-identical to pre-modes (docs/MODES.md D4). Superuser pages load lazily
// through the mode routeTable (per-mode chunks).
import { MemberDashboard } from './components/Dashboard/MemberDashboard';
import { ProjectDetail } from './components/Project/ProjectDetail';
import { SpecEditor } from './components/Project/SpecEditor';
import { Settings } from './components/Settings/Settings';
import { FocusPage } from './components/Focus/FocusPage';
import { WeeklyReview } from './components/Focus/WeeklyReview';
import { InboxProcessor } from './components/Inbox/InboxProcessor';
import { ListView } from './components/Dashboard/ListView';
import { MindMap } from './components/MindMap/MindMap';
import { GlobalAgentRuns } from './components/AgentRuns/GlobalAgentRuns';
import { SpendDashboard } from './components/Spend/SpendDashboard';
import { BrowserDashboard } from './components/Browser/BrowserDashboard';
import { OrchestratorDashboard } from './components/Orchestrator/OrchestratorDashboard';
import { BoardPage } from './components/Board/BoardPage';
import { CFOTab } from './components/CFO/CFOTab';
import { InvitationsPage } from './components/Auth/InvitationsPage';
import { ProjectAccess } from './components/Project/ProjectAccess';

export default function App() {
  const { authenticated, loading, applyLogin, isSuperuser, allowedModes, hiddenCatalogComponents } = useAuth();
  // Members with assigned personas get the mode shell (docs/MODES.md D21);
  // members without stay on the legacy grant-based experience (D4).
  const modesEnabled = isSuperuser || (Array.isArray(allowedModes) && allowedModes.length > 0);

  // Loading state
  if (loading || authenticated === null) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <div className="animate-pulse text-gray-500">Loading...</div>
      </div>
    );
  }

  // Not authenticated
  if (!authenticated) {
    return <LoginPage onSuccess={(user) => applyLogin(user)} />;
  }

  return (
    <ModeProvider
      enabled={modesEnabled}
      allowedModeIds={isSuperuser ? 'all' : allowedModes}
      hiddenComponentIds={hiddenCatalogComponents}
    >
      <Layout>
        {modesEnabled ? <ModeRoutes /> : <MemberRoutes />}
      </Layout>
    </ModeProvider>
  );
}

// Thin accent bar while a lazy mode chunk loads — kept subtle so switches
// feel like turning a page, not entering a different app.
function RouteFallback() {
  return (
    <div className="h-0.5 w-1/3 rounded animate-pulse" style={{ background: 'var(--mode-accent)' }} />
  );
}

// Mode-shell routes, generated from the registry: only the current mode's
// components are mounted (hard filtering — hidden routes don't exist), MINUS
// any components denied to this user (D21 granular override — e.g. a member
// denied 'terminals' gets Developer mode without terminals). Anything else
// redirects to the mode's (effective) landing.
function ModeRoutes() {
  const { mode, hiddenComponents } = useMode();
  if (!mode) return null;

  const routes = routesForMode(mode).filter((r) => !hiddenComponents.has(r.componentId));
  // The landing itself may be denied — fall back to the first visible route.
  const landingVisible = routes.some((r) => r.path === mode.landing);
  const landing = landingVisible
    ? mode.landing
    : routes.find((r) => !r.path.includes(':'))?.path ?? '/settings';

  return (
    <ErrorBoundary resetKey={mode.id}>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          {routes.map((r) => (
            <Route key={r.path} path={r.path} element={r.element(mode)} />
          ))}
          {/* Legacy settings deep links */}
          <Route path="/settings/me" element={<Navigate to="/settings?section=personal" replace />} />
          <Route path="/profile" element={<Navigate to="/settings?section=account" replace />} />
          <Route path="*" element={<Navigate to={landing} replace />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

// The pre-modes member experience, verbatim (docs/MODES.md D4).
function MemberRoutes() {
  const { canSeeSection } = useAuth();
  const sec = (key: string) => canSeeSection(key);

  return (
    <Routes>
      <Route path="/" element={<MemberDashboard />} />
      <Route path="/project/:slug" element={<ProjectDetail />} />
      <Route path="/project/:slug/spec" element={<SpecEditor />} />
      <Route path="/project/:slug/access" element={<ProjectAccess />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="/settings/me" element={<Navigate to="/settings?section=personal" replace />} />
      <Route path="/profile" element={<Navigate to="/settings?section=account" replace />} />
      <Route path="/invitations" element={<InvitationsPage />} />

      {/* Grantable sections */}
      {sec('focus') && <Route path="/focus" element={<FocusPage />} />}
      {sec('inbox') && <Route path="/inbox" element={<InboxProcessor />} />}
      {sec('review') && <Route path="/review" element={<WeeklyReview />} />}
      {sec('list') && <Route path="/list" element={<ListView />} />}
      {sec('mindmap') && <Route path="/mindmap" element={<MindMap />} />}
      {sec('agent-runs') && <Route path="/agent-runs" element={<GlobalAgentRuns />} />}
      {sec('spend') && <Route path="/spend" element={<SpendDashboard />} />}
      {sec('browser') && <Route path="/browser" element={<BrowserDashboard />} />}
      {sec('paperclip') && <Route path="/paperclip" element={<OrchestratorDashboard />} />}
      {sec('board') && <Route path="/board" element={<BoardPage />} />}
      {sec('cfo') && <Route path="/cfo" element={<CFOTab />} />}

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

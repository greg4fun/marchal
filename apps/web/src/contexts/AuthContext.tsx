import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { authApi } from '../lib/api';
import { PROJECT_COMPONENTS } from '../lib/accessCatalog';

const OPT_IN_COMPONENTS = new Set(PROJECT_COMPONENTS.filter(c => c.optIn).map(c => c.key));

export interface CurrentUser {
  id: string | null;
  email: string | null;
  name: string | null;
  role: 'superuser' | 'member';
}

interface AccessConfig {
  role: string | null;
  sections: string[] | 'all';
  hidden_components: Record<string, string[]>;
  // Per-project grants for opt-in components (web-ai, web_terminal): visible=1.
  granted_components?: Record<string, string[]>;
  // Projects where the opt-in web terminal is enabled for this member, or 'all'.
  web_terminal_projects?: string[] | 'all';
  // Operator modes assigned to this member (docs/MODES.md D21).
  modes?: string[];
  // Catalog components hidden for this user everywhere, overriding any mode.
  catalog_hidden?: string[];
}

interface AuthState {
  user: CurrentUser | null;
  loading: boolean;
  authenticated: boolean | null;
  isSuperuser: boolean;
  refresh: () => Promise<void>;
  applyLogin: (user?: CurrentUser | null) => void;
  logout: () => Promise<void>;
  canSeeSection: (key: string) => boolean;
  canSeeComponent: (projectId: string, component: string) => boolean;
  canUseWebTerminal: (projectId: string) => boolean;
  // Operator modes (D21): 'all' for the superuser; assigned ids for members.
  allowedModes: string[] | 'all';
  // Catalog components denied to this user everywhere (empty for superuser).
  hiddenCatalogComponents: string[];
}

const AuthContext = createContext<AuthState | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [access, setAccess] = useState<AccessConfig>({ role: null, sections: 'all', hidden_components: {} });

  // Pull effective component/section access whenever the identity changes.
  useEffect(() => {
    if (!authenticated || !user) return;
    if (user.role === 'superuser') { setAccess({ role: 'superuser', sections: 'all', hidden_components: {} }); return; }
    authApi.getMyAccess()
      .then(setAccess)
      .catch(() => setAccess({ role: 'member', sections: [], hidden_components: {} }));
  }, [authenticated, user?.id, user?.role]);

  function canSeeSection(key: string): boolean {
    if (user?.role === 'superuser' || access.sections === 'all') return true;
    return Array.isArray(access.sections) && access.sections.includes(key);
  }
  function canSeeComponent(projectId: string, component: string): boolean {
    if (user?.role === 'superuser' || access.sections === 'all') return true;
    // Opt-in components (e.g. Web AI) are hidden unless explicitly granted.
    if (OPT_IN_COMPONENTS.has(component)) {
      return !!access.granted_components?.[projectId]?.includes(component);
    }
    // Opt-out components are visible unless explicitly hidden.
    return !(access.hidden_components?.[projectId]?.includes(component));
  }
  // Opt-in: the web terminal is hidden unless explicitly granted for the project.
  function canUseWebTerminal(projectId: string): boolean {
    if (user?.role === 'superuser') return true;
    const wt = access.web_terminal_projects;
    if (wt === 'all') return true;
    return Array.isArray(wt) && wt.includes(projectId);
  }

  async function refresh() {
    // The middleware injects data-auth="required" into the served HTML as a
    // first-paint hint. Consume it once so a later refresh (e.g. right after
    // login, when the cookie now exists) re-checks via the API instead of
    // short-circuiting back to the login screen.
    const root = document.getElementById('root');
    if (root?.dataset.auth === 'required') {
      root.removeAttribute('data-auth');
      setAuthenticated(false);
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await authApi.check();
      setAuthenticated(!!data.authenticated);
      setUser(data.authenticated ? data.user : null);
    } catch {
      // If the check fails (e.g. local dev without functions), allow through.
      setAuthenticated(true);
      setUser({ id: null, email: null, name: 'Local', role: 'superuser' });
    } finally {
      setLoading(false);
    }
  }

  // Called by the login form on success — apply the returned identity directly
  // so the app transitions immediately without another round trip.
  function applyLogin(u?: CurrentUser | null) {
    document.getElementById('root')?.removeAttribute('data-auth');
    setUser(u || { id: null, email: null, name: 'Superuser', role: 'superuser' });
    setAuthenticated(true);
    setLoading(false);
  }

  async function logout() {
    try { await authApi.logout(); } catch { /* ignore */ }
    setAuthenticated(false);
    setUser(null);
  }

  useEffect(() => { refresh(); }, []);

  return (
    <AuthContext.Provider value={{
      user,
      loading,
      authenticated,
      isSuperuser: user?.role === 'superuser',
      refresh,
      applyLogin,
      logout,
      canSeeSection,
      canSeeComponent,
      canUseWebTerminal,
      allowedModes: user?.role === 'superuser' ? 'all' : (access.modes ?? []),
      hiddenCatalogComponents: user?.role === 'superuser' ? [] : (access.catalog_hidden ?? []),
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

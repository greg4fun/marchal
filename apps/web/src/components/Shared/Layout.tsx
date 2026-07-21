import { ReactNode, useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { QuickAddModal } from './QuickAddModal';
import { CommandPalette } from './CommandPalette';
import { CoachPanel } from '../Coach/CoachPanel';
import { useAuth } from '../../contexts/AuthContext';
import { authApi } from '../../lib/api';
import { GLOBAL_SECTIONS } from '../../lib/accessCatalog';
import { ProjectListPopover } from './ProjectListPopover';
// Operator-mode shell wiring (docs/MODES.md). Layout is on the check-script
// allowlist for useMode — it is the shell; feature components stay mode-blind.
import { useMode } from '../../modes/ModeContext';
import { ModeSwitcher, useModeSwitchActions } from '../../modes/ModeSwitcher';
import { ModeGuideButton } from '../../modes/ModeGuide';
import { ModeHeader } from '../../modes/ModeHeader';
import { ModeScopedToasts } from '../../modes/ModeScopedToasts';
import { ShortcutLegend } from '../../modes/ShortcutLegend';
import { useModeNotifications } from '../../modes/useModeNotifications';
import { catalogById } from '../../modes/componentCatalog';

interface NavItem {
  to: string;
  label: string;
  badge?: number;
  popover?: boolean;
  exact?: boolean;
}

export function Layout({ children }: { children: ReactNode }) {
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [lastProject, setLastProject] = useState<{ id: string; slug: string; name: string; icon: string } | null>(null);
  const location = useLocation();
  const { isSuperuser, canSeeSection } = useAuth();
  const { mode, hiddenComponents } = useMode();
  const notifications = useModeNotifications();
  const modeSwitchActions = useModeSwitchActions();

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Cmd+K → command palette
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
      }
      // Cmd+N → quick add (superuser only)
      if ((e.metaKey || e.ctrlKey) && e.key === 'n' && isSuperuser) {
        e.preventDefault();
        setQuickAddOpen(true);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSuperuser]);

  // Close mobile menu on navigation
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  // Load last opened project
  useEffect(() => {
    try {
      const stored = localStorage.getItem('marshal-last-project');
      if (stored) setLastProject(JSON.parse(stored));
    } catch {}
  }, [location.pathname]);

  // Superuser nav derives from the ACTIVE MODE's registry entry — hard
  // filtering means other modes' surfaces simply don't exist here (spec §4.3).
  // Members keep the pre-modes grant-based nav byte-identical (D4).
  const modeNavItem = (n: { componentId: string; label?: string; popover?: string; badge?: string }): NavItem | null => {
    // Granular per-user override (D21): denied components disappear from the
    // nav even when the mode includes them.
    if (hiddenComponents.has(n.componentId)) return null;
    const entry = catalogById.get(n.componentId);
    if (!entry?.route) return null;
    return {
      to: entry.route,
      label: n.label ?? entry.label,
      exact: entry.route === '/',
      popover: n.popover === 'project-list',
      badge: n.badge ? notifications.categoryCounts[n.badge as keyof typeof notifications.categoryCounts] : undefined,
    };
  };

  const navItems: NavItem[] = mode
    ? mode.nav.filter((n) => !n.overflow).map(modeNavItem).filter((i): i is NavItem => !!i)
    : [
        { to: '/', label: 'Projects', exact: true },
        // Plus any global sections the admin enabled for this member.
        ...GLOBAL_SECTIONS.filter(s => canSeeSection(s.key)).map(s => ({ to: s.to, label: s.label })),
      ];

  const moreItems: NavItem[] = mode
    ? mode.nav.filter((n) => n.overflow).map(modeNavItem).filter((i): i is NavItem => !!i)
    : [];

  // Prefix match, but boundary-aware so /terminal doesn't light up on /terminals.
  const isActive = (item: NavItem) =>
    item.to === '/' || item.exact
      ? location.pathname === item.to
      : location.pathname === item.to || location.pathname.startsWith(item.to + '/');

  // In mobile the hamburger renders everything flat, as before.
  const allItems = [...navItems, ...moreItems];

  return (
    <div className="min-h-screen bg-gray-950 overflow-x-hidden">
      <nav className="border-b border-gray-800 bg-gray-950/80 backdrop-blur-sm sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between h-14 sm:h-16">
            <div className="flex items-center gap-3 sm:gap-5">
              <Link to={mode ? mode.landing : '/'} className="text-lg sm:text-xl font-bold text-white tracking-tight">
                marshal
              </Link>
              {/* Mode switcher — the ONLY door between modes (always visible) */}
              {mode && (
                <span className="flex items-center gap-1.5">
                  <ModeSwitcher
                    countForMode={notifications.countForMode}
                    quietOtherModes={notifications.quietOtherModes}
                    setQuietOtherModes={notifications.setQuietOtherModes}
                  />
                  {/* "?" — plain-language guide to what each mode is for */}
                  <ModeGuideButton />
                </span>
              )}
              {/* Desktop nav */}
              <div className="hidden lg:flex items-center gap-1">
                {navItems.map((item) => {
                  const inner =
                    item.badge && item.badge > 0 ? (
                      <span className="flex items-center gap-1.5">
                        {item.label}
                        <span className="text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center" style={{ background: 'var(--mode-accent)' }}>
                          {item.badge}
                        </span>
                      </span>
                    ) : (
                      item.label
                    );
                  const navLink = (
                    <NavLink to={item.to} current={isActive(item)} accented={!!mode}>
                      {inner}
                    </NavLink>
                  );
                  // The List item keeps its click-to-navigate behaviour but also
                  // reveals a project quick-switcher popover on hover.
                  return item.popover ? (
                    <HoverPopover key={item.to} trigger={navLink}>
                      {(close) => <ProjectListPopover onNavigate={close} />}
                    </HoverPopover>
                  ) : (
                    <span key={item.to}>{navLink}</span>
                  );
                })}
                {moreItems.length > 0 && (
                  <MoreMenu items={moreItems} isActive={isActive} />
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {/* Last opened project */}
              {lastProject && !location.pathname.includes(`/project/${lastProject.slug}`) && (
                <Link
                  to={`/project/${lastProject.slug}`}
                  className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-gray-800/50 hover:bg-gray-800 text-gray-400 hover:text-gray-200 text-xs transition-colors"
                  title={`Last opened: ${lastProject.name}`}
                >
                  <span>{lastProject.icon}</span>
                  <span className="max-w-[100px] truncate">{lastProject.name}</span>
                </Link>
              )}
              {isSuperuser && (
                <>
                  <button
                    onClick={() => setQuickAddOpen(true)}
                    className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-gray-200 text-sm transition-colors"
                  >
                    <span>Quick Add</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-gray-700 text-xs font-mono">⌘N</kbd>
                  </button>
                  {/* Mobile: compact quick add */}
                  <button
                    onClick={() => setQuickAddOpen(true)}
                    className="sm:hidden p-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-400 text-sm"
                  >
                    +
                  </button>
                </>
              )}
              {/* Keyboard-shortcut legend (also on the ? key) */}
              <ShortcutLegend />
              {/* User menu */}
              <UserMenu />
              {/* Mobile hamburger */}
              <button
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="lg:hidden p-2 rounded-lg hover:bg-gray-800 text-gray-400 hover:text-white transition-colors"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  {mobileMenuOpen ? (
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  ) : (
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                  )}
                </svg>
              </button>
            </div>
          </div>
        </div>

        {/* Mobile nav menu */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-gray-800 bg-gray-950/95 backdrop-blur-sm">
            <div className="px-4 py-3 space-y-1">
              {allItems.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    location.pathname === item.to
                      ? 'bg-gray-800 text-white'
                      : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800/50'
                  }`}
                >
                  {item.label}
                  {item.badge && item.badge > 0 && (
                    <span className="text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center" style={{ background: 'var(--mode-accent)' }}>
                      {item.badge}
                    </span>
                  )}
                </Link>
              ))}
            </div>
          </div>
        )}
      </nav>

      {/* Mode annunciation strip — label + accent + focus question + Now/Next
          (spec §4.8). Self-hides for member users. */}
      <ModeHeader />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6">
        {children}
      </main>

      {/* Quick task floating button (next to coach) */}
      {isSuperuser && lastProject && (
        <button
          onClick={() => setQuickAddOpen(true)}
          className="fixed bottom-6 right-16 z-30 w-10 h-10 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg flex items-center justify-center transition-colors"
          title={`Quick add to ${lastProject.name}`}
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
        </button>
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        navTargets={allItems.map((i) => ({ to: i.to, label: i.label }))}
        onQuickAdd={isSuperuser ? () => { setPaletteOpen(false); setQuickAddOpen(true); } : undefined}
        extraActions={modeSwitchActions}
      />
      {isSuperuser && <QuickAddModal open={quickAddOpen} onClose={() => setQuickAddOpen(false)} />}
      {isSuperuser && <CoachPanel />}
      {/* Execution toasts render only when agent-activity is live for the
          current mode (spec §4.5); badge counts keep flowing regardless. */}
      {isSuperuser && <ModeScopedToasts live={notifications.isCategoryLive('agent-activity')} />}
    </div>
  );
}

function UserMenu() {
  const { user, isSuperuser, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    authApi.myInvitations().then(r => setPending(Array.isArray(r) ? r.length : 0)).catch(() => {});
  }, []);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const initial = (user?.name || user?.email || '?').trim().charAt(0).toUpperCase();

  async function handleLogout() {
    await logout();
    navigate('/');
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(o => !o)}
        className="relative w-8 h-8 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold flex items-center justify-center transition-colors"
        title={user?.email || 'Account'}
      >
        {initial}
        {pending > 0 && (
          <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center">{pending}</span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-56 bg-gray-900 border border-gray-800 rounded-xl shadow-xl py-1 z-50">
          <div className="px-4 py-2 border-b border-gray-800">
            <div className="text-sm text-white truncate">{user?.name || 'Account'}</div>
            <div className="text-xs text-gray-500 truncate">{user?.email}</div>
            <div className="text-[10px] text-amber-400 uppercase tracking-wide mt-0.5">{user?.role}</div>
          </div>
          <MenuLink to="/settings?section=account" onClick={() => setOpen(false)}>Account</MenuLink>
          {isSuperuser && <MenuLink to="/settings?section=personal" onClick={() => setOpen(false)}>Personal Profile</MenuLink>}
          <MenuLink to="/invitations" onClick={() => setOpen(false)}>
            Invitations{pending > 0 && <span className="ml-1.5 bg-red-500 text-white text-[10px] px-1.5 rounded-full">{pending}</span>}
          </MenuLink>
          {isSuperuser && <MenuLink to="/admin/users" onClick={() => setOpen(false)}>Manage Users</MenuLink>}
          <button onClick={handleLogout} className="w-full text-left px-4 py-2 text-sm text-red-400 hover:bg-gray-800">Log out</button>
        </div>
      )}
    </div>
  );
}

// "More ▾" dropdown at the end of the primary nav for lower-traffic sections.
// Click-to-open (with outside-click close) to match the UserMenu behaviour;
// the trigger highlights whenever the current route lives inside it.
function MoreMenu({ items, isActive }: { items: NavItem[]; isActive: (item: NavItem) => boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const containsCurrent = items.some((i) => isActive(i));

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  // Close on navigation
  useEffect(() => { setOpen(false); }, [location.pathname]);

  const badgeTotal = items.reduce((sum, i) => sum + (i.badge || 0), 0);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
          containsCurrent || open
            ? 'bg-gray-800 text-white'
            : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800/50'
        }`}
      >
        More
        {badgeTotal > 0 && (
          <span className="text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center" style={{ background: 'var(--mode-accent)' }}>
            {badgeTotal}
          </span>
        )}
        <svg className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-1 w-48 bg-gray-900 border border-gray-800 rounded-xl shadow-xl py-1 z-50">
          {items.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setOpen(false)}
              className={`flex items-center justify-between px-4 py-2 text-sm transition-colors ${
                isActive(item)
                  ? 'bg-gray-800 text-white'
                  : 'text-gray-300 hover:bg-gray-800 hover:text-white'
              }`}
            >
              {item.label}
              {item.badge && item.badge > 0 ? (
                <span className="text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center" style={{ background: 'var(--mode-accent)' }}>
                  {item.badge}
                </span>
              ) : null}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function MenuLink({ to, onClick, children }: { to: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Link to={to} onClick={onClick} className="block px-4 py-2 text-sm text-gray-300 hover:bg-gray-800 hover:text-white">
      {children}
    </Link>
  );
}

// Wraps a nav trigger so the popover opens on hover (with a small close delay so
// the cursor can travel from the trigger into the popover) and on keyboard focus.
// Clicking the trigger still navigates normally.
function HoverPopover({
  trigger,
  children,
}: {
  trigger: React.ReactNode;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function show() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpen(true);
  }
  function hide() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(false), 150);
  }

  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);

  return (
    <div
      className="relative"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {trigger}
      {open && children(() => setOpen(false))}
    </div>
  );
}

function NavLink({ to, current, accented, children }: { to: string; current: boolean; accented?: boolean; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
        current
          ? accented ? '' : 'bg-gray-800 text-white'
          : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800/50'
      }`}
      // Mode accent for the active item (superuser); members keep gray-800.
      style={current && accented ? { background: 'var(--mode-accent-soft)', color: 'var(--mode-accent-text)' } : undefined}
    >
      {children}
    </Link>
  );
}

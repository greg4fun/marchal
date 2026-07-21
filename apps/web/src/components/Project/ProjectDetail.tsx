import { useState, useRef, useEffect } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useProject, useUpdateProject, useDeleteProject, useDashboard, useScanProject, useMachines, useSyncState, useExecutionLog, useBoardAgents } from '../../hooks/useProjects';
import { StatusBadge } from '../Shared/StatusBadge';
import { HealthIndicator } from '../Dashboard/HealthIndicator';
import { TaskList } from './TaskList';
import { NotesFeed } from './NotesFeed';
import { ActivityTimeline } from './ActivityTimeline';
import { LocalSpecs } from './LocalSpecs';
import { AiAnalysis } from './AiAnalysis';
import { FilesTab } from './FilesTab';
import { ActionPlanView } from './ActionPlanView';
import { LaunchPlanView } from './LaunchPlanView';
import { Roadmap } from './Roadmap';
import { CommandCentre } from './CommandCentre';
import { AgentRuns } from './AgentRuns';
import { ProjectSpend } from '../Spend/ProjectSpend';
import { AgentContext } from './AgentContext';
import { WorkflowSettings } from './WorkflowSettings';
import { ProjectTerminalTab } from './ProjectTerminalTab';
import { WebTerminal } from './WebTerminal';
import { VcsGraph } from './VcsGraph';
import { ProjectVSCodeTab } from './ProjectVSCodeTab';
import { ProjectWebAITab } from './ProjectWebAITab';
import { DocFreshnessRow } from './DocFreshnessRow';
import { ReadmeButton } from './ReadmeButton';
import { SpecTab } from './SpecTab';
import { IdeationButton } from './IdeationButton';
import { ProjectEndpoints } from './ProjectEndpoints';
import { ProjectDeckCard } from './ProjectDeckCard';
import { useAuth } from '../../contexts/AuthContext';
import { recordProjectOpen } from '../../lib/projectUsage';

const STATUSES = ['idea', 'exploring', 'building', 'launched', 'paused', 'abandoned', 'parked', 'hidden'];

const TAB_KEYS = ['tasks', 'spec', 'notes', 'plan', 'command', 'terminal', 'web-terminal', 'vscode', 'ai', 'agent-runs', 'workflow', 'files', 'spend', 'vcs'] as const;
type ProjectTab = (typeof TAB_KEYS)[number];

const TAB_LABELS: Record<ProjectTab, string> = {
  tasks: 'Tasks',
  spec: 'Specification',
  notes: 'Notes',
  plan: 'Plan',
  command: 'Prompts',
  terminal: 'Terminal',
  'web-terminal': 'Web Terminal',
  vscode: 'VS Code',
  ai: 'AI',
  'agent-runs': 'Agent Runs',
  workflow: 'Workflow',
  files: 'Files',
  spend: 'Spend',
  vcs: 'Git Tree',
};

// Old ?tab= values from before the 18→13 tab merge. Map them onto the tab
// that absorbed the content so deep links / bookmarks keep working.
const LEGACY_TAB_MAP: Record<string, ProjectTab> = {
  roadmap: 'plan',        // Roadmap timeline lives inside Plan now
  'web-ai': 'ai',         // Web AI is the "Web" mode of the AI tab
  'local-specs': 'files', // Specs are a section of Files
  activity: 'tasks',      // Activity moved to a header popover
  workspace: 'tasks',     // Workspace tab was removed
};

// allowedTabs: operator-mode tab filter injected by the shell (routeTable) —
// 'all' (default) preserves the pre-modes behaviour for member users.
export function ProjectDetail({ allowedTabs = 'all' }: { allowedTabs?: string[] | 'all' }) {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { canSeeComponent, isSuperuser, canUseWebTerminal } = useAuth();
  const { data: project, isLoading } = useProject(slug!);
  const updateProject = useUpdateProject();
  const deleteProject = useDeleteProject();
  const scanProject = useScanProject();
  const { data: dashboardData } = useDashboard();
  const { data: machines = [] } = useMachines();
  const { data: execLog = [] } = useExecutionLog(project ? { project_id: project?.id, limit: 10 } : undefined);
  const [searchParams, setSearchParams] = useSearchParams();
  // Operator-mode tab filter (injected by the shell) — applies to the strip,
  // the ?tab= deep link, and the fallback so hidden tabs are never mounted.
  const tabAllowed = (tab: string) => allowedTabs === 'all' || allowedTabs.includes(tab);
  const urlTab = searchParams.get('tab');
  const [activeTab, setActiveTabState] = useState<ProjectTab>(() => {
    const resolve = (t: string | null): ProjectTab | null => {
      if (!t) return null;
      if ((TAB_KEYS as readonly string[]).includes(t)) return t as ProjectTab;
      if (LEGACY_TAB_MAP[t]) return LEGACY_TAB_MAP[t];
      return null;
    };
    const fromUrl = resolve(urlTab);
    if (fromUrl && tabAllowed(fromUrl)) return fromUrl;
    if (tabAllowed('terminal')) return 'terminal';
    const first = TAB_KEYS.find((t) => t !== 'web-terminal' && tabAllowed(t));
    return first ?? 'terminal';
  });
  // Keep the active tab in the URL (?tab=...) so refresh/back restores it.
  const setActiveTab = (tab: ProjectTab) => {
    setActiveTabState(tab);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set('tab', tab);
      return next;
    }, { replace: true });
  };
  const [terminalMode, setTerminalMode] = useState<'shell' | 'agent'>('shell');
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', tagline: '', status: '', local_directory: '', project_path: '', local_port: '', prod_url: '' });
  const [activityOpen, setActivityOpen] = useState(false);
  // Set-once settings drawer — collapsed by default, expand state remembered.
  const [settingsOpen, setSettingsOpen] = useState(() => localStorage.getItem('project-settings-open') === '1');
  function toggleSettings() {
    setSettingsOpen((o) => {
      const next = !o;
      localStorage.setItem('project-settings-open', next ? '1' : '0');
      return next;
    });
  }

  // Merged tabs stay visible if the member holds EITHER constituent grant;
  // the inner toggle then gates each half on its original key. Mode filtering
  // (tabAllowed) composes on top: a tab shows only if BOTH allow it.
  function canSeeTab(tab: string): boolean {
    if (!project) return false;
    if (!tabAllowed(tab)) return false;
    if (tab === 'plan') return canSeeComponent(project.id, 'plan') || canSeeComponent(project.id, 'roadmap');
    if (tab === 'ai') return canSeeComponent(project.id, 'ai') || canSeeComponent(project.id, 'web-ai');
    if (tab === 'files') return canSeeComponent(project.id, 'files') || canSeeComponent(project.id, 'local-specs');
    return canSeeComponent(project.id, tab);
  }

  // If the current tab is hidden (member grant or mode filter), fall back to
  // the first visible one.
  useEffect(() => {
    if (project && activeTab !== 'web-terminal' && !canSeeTab(activeTab)) {
      const firstVisible = TAB_KEYS.filter((t) => t !== 'web-terminal').find((t) => canSeeTab(t));
      if (firstVisible) setActiveTab(firstVisible);
      else if (canUseWebTerminal(project.id) && tabAllowed('web-terminal')) setActiveTab('web-terminal');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id, allowedTabs]);

  useEffect(() => {
    if (project) {
      document.title = `${project.name} — marshal`;
      // Track last opened project
      localStorage.setItem('marshal-last-project', JSON.stringify({
        id: project.id,
        slug: project.slug,
        name: project.name,
        icon: project.icon,
      }));
      // Bump usage count so the List nav hover-popover can rank by "most used".
      recordProjectOpen(project.slug);
    } else {
      document.title = 'marshal';
    }
    return () => { document.title = 'marshal'; };
  }, [project?.name]);

  if (isLoading) {
    return <div className="flex items-center justify-center h-64 text-gray-500">Loading...</div>;
  }

  if (!project) {
    return (
      <div className="text-center py-16">
        <h2 className="text-xl text-gray-400">Project not found</h2>
        <Link to="/" className="text-indigo-400 hover:underline mt-2 inline-block">Back to dashboard</Link>
      </div>
    );
  }

  function startEditing() {
    setEditForm({ name: project.name, tagline: project.tagline || '', status: project.status, local_directory: project.local_directory || '', project_path: project.project_path || '', local_port: project.local_port != null ? String(project.local_port) : '', prod_url: project.prod_url || '' });
    setEditing(true);
  }

  async function saveEdit() {
    const hadPath = project.local_directory;
    const { local_port, prod_url, ...rest } = editForm;
    await updateProject.mutateAsync({
      id: project.id,
      ...rest,
      local_port: local_port === '' ? null : Number(local_port),
      prod_url: prod_url.trim() || null,
    });
    setEditing(false);
    // Auto-scan if local_directory was just set or changed
    if (editForm.local_directory && editForm.local_directory !== hadPath) {
      scanProject.mutate({ projectId: project.id, localDirectory: editForm.local_directory });
    }
  }

  async function handleDelete() {
    if (confirm('Archive this project? It can be restored later.')) {
      await deleteProject.mutateAsync(project.id);
      navigate('/');
    }
  }

  async function handleStatusChange(status: string) {
    await updateProject.mutateAsync({ id: project.id, status });
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <Link to="/" className="text-sm text-gray-500 hover:text-gray-300 mb-2 inline-block">
            ← Dashboard
          </Link>
          {editing ? (
            <div className="space-y-2">
              <input
                value={editForm.name}
                onChange={(e) => setEditForm(f => ({ ...f, name: e.target.value }))}
                className="bg-gray-800 rounded-lg px-3 py-2 text-xl font-bold text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 w-full"
              />
              <input
                value={editForm.tagline}
                onChange={(e) => setEditForm(f => ({ ...f, tagline: e.target.value }))}
                placeholder="Tagline..."
                className="bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 w-full"
              />
              <input
                value={editForm.local_directory}
                onChange={(e) => setEditForm(f => ({ ...f, local_directory: e.target.value }))}
                placeholder="/Users/you/projects/my-project"
                className="bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 w-full font-mono"
              />
              <input
                value={editForm.project_path}
                onChange={(e) => setEditForm(f => ({ ...f, project_path: e.target.value }))}
                placeholder="Project path for git ops (defaults to local directory)"
                className="bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 w-full font-mono"
              />
              <div className="flex gap-2">
                <input
                  value={editForm.local_port}
                  onChange={(e) => setEditForm(f => ({ ...f, local_port: e.target.value.replace(/[^0-9]/g, '') }))}
                  placeholder="Local dev port (blank = auto)"
                  className="bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 w-40 font-mono"
                />
                <input
                  value={editForm.prod_url}
                  onChange={(e) => setEditForm(f => ({ ...f, prod_url: e.target.value }))}
                  placeholder="Production URL (auto-filled on deploy)"
                  className="bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 flex-1 font-mono"
                />
              </div>
              <div className="flex gap-2">
                <button onClick={saveEdit} className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-sm hover:bg-indigo-500">Save</button>
                <button onClick={() => setEditing(false)} className="px-3 py-1.5 rounded-lg text-gray-400 hover:text-white text-sm">Cancel</button>
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-3">
                <span className="text-3xl">{project.icon}</span>
                <h1 className="text-2xl font-bold text-white">{project.name}</h1>
                <HealthIndicator lastActivityAt={project.last_activity_at} />
              </div>
              {project.tagline && <p className="text-gray-400 mt-1 ml-12">{project.tagline}</p>}
              {project.local_directory && (
                <p className="text-xs text-gray-600 mt-0.5 ml-12 font-mono">{project.local_directory}</p>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Activity — lives in a lazy header popover (the old Activity tab). The
              timeline only mounts (and fetches) when the popover is opened. */}
          {canSeeTab('activity') && (
            <div className="relative">
              <button
                onClick={() => setActivityOpen((o) => !o)}
                title="Recent activity"
                className={`p-2 rounded-lg transition-colors ${activityOpen ? 'bg-gray-700 text-gray-200' : 'bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-gray-200'}`}
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </button>
              {activityOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setActivityOpen(false)} />
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 max-h-96 overflow-y-auto bg-gray-900 border border-gray-700 rounded-lg shadow-xl z-50 p-3">
                    <h3 className="text-xs text-gray-500 uppercase tracking-wider mb-2">Recent Activity</h3>
                    <ActivityTimeline projectId={project.id} />
                  </div>
                </>
              )}
            </div>
          )}
          {isSuperuser && (<>
          <ReadmeButton projectId={project.id} />
          <IdeationButton projectId={project.id} />
          <Link
            to={`/project/${slug}/access`}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors flex items-center gap-1.5"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m6-1.13a4 4 0 100-8 4 4 0 000 8z" />
            </svg>
            Access
          </Link>
          <button
            onClick={startEditing}
            className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm transition-colors"
          >
            Edit
          </button>
          <button
            onClick={handleDelete}
            className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-red-900/50 text-gray-400 hover:text-red-400 text-sm transition-colors"
          >
            Archive
          </button>
          </>)}
        </div>
      </div>

      {/* Local dev + production endpoints */}
      <ProjectEndpoints project={project} machines={machines} editable={isSuperuser} />

      {/* Live Deckle decks for this project — hides itself when there is no pitch pack */}
      <ProjectDeckCard projectId={project.id} />

      {/* Status switcher */}
      <div className="flex items-center gap-2 flex-wrap">
        {STATUSES.map((s) => (
          <button
            key={s}
            onClick={() => handleStatusChange(s)}
            className={`transition-all ${project.status === s ? 'scale-105' : 'opacity-60 hover:opacity-100'}`}
          >
            <StatusBadge status={s} />
          </button>
        ))}
      </div>

      {/* Objective, Definition of Done & parent selector — superuser only */}
      {isSuperuser && (<>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <InlineTextField
          label="Objective"
          value={project.objective || ''}
          placeholder="What is this project trying to achieve?"
          onSave={(value) => updateProject.mutate({ id: project.id, objective: value || null })}
        />
        <InlineTextField
          label="Definition of Done"
          value={project.definition_of_done || ''}
          placeholder="How do we know this project is complete?"
          onSave={(value) => updateProject.mutate({ id: project.id, definition_of_done: value || null })}
        />
      </div>

      {/* Parent project selector + children */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500 whitespace-nowrap">Parent:</span>
          <select
            value={project.parent_id || ''}
            onChange={(e) => updateProject.mutate({ id: project.id, parent_id: e.target.value || null })}
            className="bg-gray-800 text-sm text-gray-300 rounded-lg px-3 py-1.5 border border-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 min-w-[180px]"
          >
            <option value="">None (top-level)</option>
            {(dashboardData?.projects || [])
              .filter((p: any) => p.id !== project.id && !p.parent_id)
              .map((p: any) => (
                <option key={p.id} value={p.id}>{p.icon} {p.name}</option>
              ))
            }
          </select>
        </div>
        {project.parent && (
          <Link to={`/project/${project.parent.slug}`} className="text-sm text-indigo-400 hover:underline flex items-center gap-1">
            {project.parent.icon} {project.parent.name}
          </Link>
        )}
      </div>
      </>)}

      {/* Launch buttons — always visible (the settings around them live in the drawer) */}
      {project.local_directory && isSuperuser && (
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => { setTerminalMode('agent'); setActiveTab('terminal'); }}
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-cyan-700/30 hover:bg-cyan-700/50 text-cyan-200 border border-cyan-500/40 transition-colors whitespace-nowrap"
            title="Open an autonomous agent tmux session for this project (lp-agent- prefix, skip-permissions)"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
            Start agent session
          </button>
          <button
            onClick={() => { setTerminalMode('shell'); setActiveTab('terminal'); }}
            className="text-xs px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-700 transition-colors whitespace-nowrap"
            title="Open an interactive tmux shell for this project"
          >
            Open shell
          </button>
        </div>
      )}

      {/* Recent execution log */}
      {execLog.length > 0 && (
        <details className="bg-gray-900/50 border border-gray-800 rounded-lg">
          <summary className="px-4 py-2 text-xs text-gray-500 cursor-pointer hover:text-gray-300 transition-colors">
            Execution Log ({execLog.length} recent)
          </summary>
          <div className="px-4 pb-3 space-y-1">
            {execLog.map((entry: any) => (
              <div key={entry.id} className="flex items-center gap-2 text-xs py-0.5">
                <span className="text-gray-600 font-mono w-32 flex-shrink-0">{new Date(entry.created_at).toLocaleString()}</span>
                <span className="text-gray-400">{entry.machine_name}</span>
                <span className="text-gray-300">{entry.action}</span>
                {entry.commit_hash && <span className="text-gray-600 font-mono">{entry.commit_hash}</span>}
                {entry.detail && <span className="text-gray-500 truncate">{entry.detail}</span>}
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Set-once project settings — one collapsible drawer, collapsed by default */}
      {isSuperuser && (
        <div className="bg-gray-900/30 border border-gray-800 rounded-lg">
          <button
            onClick={toggleSettings}
            className="w-full flex items-center justify-between px-4 py-2.5 text-sm text-gray-400 hover:text-gray-200 transition-colors"
          >
            <span>⚙ Project settings</span>
            <span className="text-xs">{settingsOpen ? '▲' : '▼'}</span>
          </button>
          {settingsOpen && (
            <div className="px-3 pb-3">
              <ProjectSettingsPanel project={project} machines={machines} />
            </div>
          )}
        </div>
      )}

      {/* Children list */}
      {project.children && project.children.length > 0 && (
        <div className="bg-gray-900/50 border border-gray-800 rounded-lg p-4">
          <h3 className="text-xs text-gray-500 uppercase tracking-wider mb-2">Sub-projects ({project.children.length})</h3>
          <div className="space-y-1">
            {project.children.map((child: any) => (
              <Link
                key={child.id}
                to={`/project/${child.slug}`}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-gray-800 transition-colors group"
              >
                <span>{child.icon}</span>
                <span className="text-sm text-gray-300 group-hover:text-indigo-400">{child.name}</span>
                <StatusBadge status={child.status} />
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="border-b border-gray-800 -mx-4 sm:mx-0">
        <div className="flex gap-1 overflow-x-auto px-4 sm:px-0 scrollbar-hide">
          {TAB_KEYS.filter((tab) => tab !== 'web-terminal' && canSeeTab(tab)).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3 sm:px-4 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap flex-shrink-0 ${
                activeTab === tab
                  ? 'border-indigo-500 text-white'
                  : 'border-transparent text-gray-500 hover:text-gray-300'
              }`}
            >
              {TAB_LABELS[tab] ?? tab}
            </button>
          ))}
          {canUseWebTerminal(project.id) && tabAllowed('web-terminal') && (
            <button
              onClick={() => setActiveTab('web-terminal')}
              className={`px-3 sm:px-4 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap flex-shrink-0 ${
                activeTab === 'web-terminal'
                  ? 'border-indigo-500 text-white'
                  : 'border-transparent text-gray-500 hover:text-gray-300'
              }`}
            >
              Web Terminal
            </button>
          )}
        </div>
      </div>

      {/* Tab content */}
      {activeTab === 'tasks' && <TaskList projectId={project.id} subProjects={project.children} autoAnalyse={!!project.auto_analyse_tasks} />}
      {activeTab === 'spec' && <SpecTab project={project} canEdit={isSuperuser} />}
      {activeTab === 'notes' && <NotesFeed projectId={project.id} localDirectory={project.local_directory} />}
      {activeTab === 'plan' && (
        <PlanTab
          project={project}
          canSeeList={canSeeComponent(project.id, 'plan')}
          canSeeTimeline={canSeeComponent(project.id, 'roadmap')}
        />
      )}
      {activeTab === 'command' && <CommandCentre projectId={project.id} autoRun={!!project.auto_run} defaultMachineId={project.default_machine_id} defaultAgent={project.default_agent || 'claude'} canExecute={isSuperuser || ['execute', 'full'].includes(project.my_access_level)} />}
      {/* key={project.id} forces a full remount when navigating between projects. Without it
          React Router keeps ProjectDetail mounted across slug changes, so these tabs would reuse
          the same instance — and their mount-only effects (xterm + WebSocket attach) would stay
          bound to the PREVIOUS project's tmux session, leaking the old terminal into the new project. */}
      {activeTab === 'terminal' && <ProjectTerminalTab key={project.id} project={project} machines={machines} initialMode={terminalMode} />}
      {activeTab === 'web-terminal' && <WebTerminal key={project.id} project={project} machines={machines} />}
      {activeTab === 'vcs' && <VcsGraph project={project} machines={machines} />}
      {activeTab === 'vscode' && <ProjectVSCodeTab project={project} machines={machines} />}
      {activeTab === 'agent-runs' && <AgentRuns projectId={project.id} />}
      {activeTab === 'workflow' && <WorkflowSettings project={project} />}
      {activeTab === 'files' && (
        <FilesSpecsTab
          project={project}
          canSeeFiles={canSeeComponent(project.id, 'files')}
          canSeeSpecs={canSeeComponent(project.id, 'local-specs')}
        />
      )}
      {activeTab === 'ai' && (
        <AiTab
          project={project}
          canSeeApi={canSeeComponent(project.id, 'ai')}
          canSeeWeb={canSeeComponent(project.id, 'web-ai')}
        />
      )}
      {activeTab === 'spend' && <ProjectSpend project={project} />}
    </div>
  );
}

// Small segmented view switcher used by the merged tabs (Plan, AI, Files).
function SegmentedToggle<T extends string>({ options, value, onChange }: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex rounded-lg bg-gray-800/80 border border-gray-700 p-0.5">
      {options.map((o) => (
        <button
          key={o.key}
          onClick={() => onChange(o.key)}
          className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
            value === o.key ? 'bg-gray-700 text-white' : 'text-gray-400 hover:text-gray-200'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Plan tab = action-plan List (ActionPlanView) + Timeline (the old Roadmap tab)
// + Launch (board-generated go-to-market plan). List/Timeline read the same
// useActionPlans data; Launch has its own gtm-plan query.
function PlanTab({ project, canSeeList, canSeeTimeline }: { project: any; canSeeList: boolean; canSeeTimeline: boolean }) {
  type PlanView = 'list' | 'timeline' | 'launch';
  const [view, setView] = useState<PlanView>(() => {
    const stored = localStorage.getItem('project-plan-view');
    return stored === 'timeline' || stored === 'launch' ? stored : 'list';
  });
  // Clamp the persisted choice to what this member is allowed to see.
  // Launch rides on the same grant as List (the `plan` component).
  const effective: PlanView =
    view === 'timeline' ? (canSeeTimeline ? 'timeline' : (canSeeList ? 'list' : 'timeline'))
    : view === 'launch' ? (canSeeList ? 'launch' : 'timeline')
    : (canSeeList ? 'list' : 'timeline');
  const options = [
    ...(canSeeList ? [{ key: 'list' as PlanView, label: 'List' }] : []),
    ...(canSeeTimeline ? [{ key: 'timeline' as PlanView, label: 'Timeline' }] : []),
    ...(canSeeList ? [{ key: 'launch' as PlanView, label: 'Launch' }] : []),
  ];
  return (
    <div className="space-y-4">
      {options.length > 1 && (
        <SegmentedToggle
          options={options}
          value={effective}
          onChange={(v) => { setView(v); localStorage.setItem('project-plan-view', v); }}
        />
      )}
      {effective === 'list' ? <ActionPlanView project={project} />
        : effective === 'launch' ? <LaunchPlanView project={project} />
        : <Roadmap project={project} />}
    </div>
  );
}

// AI tab = API analysis (AiAnalysis) + Web mode (the old Web AI tab, opt-in grant).
function AiTab({ project, canSeeApi, canSeeWeb }: { project: any; canSeeApi: boolean; canSeeWeb: boolean }) {
  const [mode, setMode] = useState<'api' | 'web'>(() =>
    localStorage.getItem('project-ai-mode') === 'web' ? 'web' : 'api'
  );
  const effective: 'api' | 'web' = mode === 'web'
    ? (canSeeWeb ? 'web' : 'api')
    : (canSeeApi ? 'api' : 'web');
  return (
    <div className="space-y-4">
      {canSeeApi && canSeeWeb && (
        <SegmentedToggle
          options={[{ key: 'api' as const, label: 'API' }, { key: 'web' as const, label: 'Web' }]}
          value={effective}
          onChange={(v) => { setMode(v); localStorage.setItem('project-ai-mode', v); }}
        />
      )}
      {effective === 'api' ? <AiAnalysis project={project} /> : <ProjectWebAITab project={project} />}
    </div>
  );
}

// Files tab = attachments (FilesTab) + the old Specs tab (LocalSpecs).
function FilesSpecsTab({ project, canSeeFiles, canSeeSpecs }: { project: any; canSeeFiles: boolean; canSeeSpecs: boolean }) {
  const [section, setSection] = useState<'files' | 'specs'>(() =>
    localStorage.getItem('project-files-section') === 'specs' ? 'specs' : 'files'
  );
  const effective: 'files' | 'specs' = section === 'specs'
    ? (canSeeSpecs ? 'specs' : 'files')
    : (canSeeFiles ? 'files' : 'specs');
  return (
    <div className="space-y-4">
      {canSeeFiles && canSeeSpecs && (
        <SegmentedToggle
          options={[{ key: 'files' as const, label: 'Files' }, { key: 'specs' as const, label: 'Specs' }]}
          value={effective}
          onChange={(v) => { setSection(v); localStorage.setItem('project-files-section', v); }}
        />
      )}
      {effective === 'files' ? <FilesTab projectId={project.id} /> : <LocalSpecs project={project} />}
    </div>
  );
}

// All the set-once project settings, grouped into the collapsible "⚙ Project
// settings" drawer. Rendered only while the drawer is open, which also gates
// the polling sync-state query (10s) and the board-agents fetch to when the
// owner is actually looking at them.
function ProjectSettingsPanel({ project, machines }: { project: any; machines: any[] }) {
  const updateProject = useUpdateProject();
  const { data: syncStates = [] } = useSyncState({ project_id: project.id });
  const { data: boardAgents = [] } = useBoardAgents();
  const [snapNote, setSnapNote] = useState('');

  return (
    <div className="space-y-3">
      {/* Machine selector + sync status */}
      {machines.length > 1 && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 bg-gray-900/50 border border-gray-800 rounded-lg px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500 whitespace-nowrap">Execution Target:</span>
            <select
              value={project.default_machine_id || ''}
              onChange={(e) => updateProject.mutate({ id: project.id, default_machine_id: e.target.value || null })}
              className="bg-gray-800 text-sm text-gray-300 rounded-lg px-3 py-1.5 border border-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 min-w-[180px]"
            >
              <option value="">Default (local)</option>
              {machines.map((m: any) => (
                <option key={m.id} value={m.id}>
                  {m.status === 'online' ? '●' : '○'} {m.display_name}
                </option>
              ))}
            </select>
          </div>

          {/* Sync status + Sync Now */}
          {syncStates.length > 0 && (
            <div className="flex items-center gap-3 text-xs">
              {syncStates.map((ss: any) => {
                const statusColor = ss.status === 'idle' ? 'text-green-400' : ss.status === 'pushing' || ss.status === 'pulling' ? 'text-blue-400' : ss.status === 'conflict' ? 'text-amber-400' : ss.status === 'error' ? 'text-red-400' : 'text-gray-500';
                const statusIcon = ss.status === 'idle' ? '✓' : ss.status === 'pushing' || ss.status === 'pulling' ? '↻' : ss.status === 'conflict' ? '⚠' : ss.status === 'error' ? '✗' : '–';
                return (
                  <span key={ss.id} className={`flex items-center gap-1 ${statusColor}`}>
                    <span>{statusIcon}</span>
                    <span className="text-gray-400">{ss.machine_name}:</span>
                    <span>{ss.status}</span>
                    {ss.last_commit_hash && <span className="text-gray-600 font-mono">{ss.last_commit_hash}</span>}
                  </span>
                );
              })}
            </div>
          )}

          <button
            onClick={async () => {
              // Trigger sync by updating sync state to 'pushing' for all online machines with this project
              for (const m of machines.filter((m: any) => m.status === 'online')) {
                await fetch('/api/sync-state', {
                  method: 'PUT',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ project_id: project.id, machine_id: m.id, status: 'pulling', direction: 'pull' }),
                });
              }
            }}
            className="px-3 py-1.5 rounded-lg text-xs bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
          >
            Sync Now
          </button>

          <button
            onClick={async () => {
              setSnapNote('');
              try {
                const res = await fetch(`/api/projects/${project.id}/terminal-input`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  // Run on the selected Execution Target (where the latest code is).
                  body: JSON.stringify({ control: 'snapshot', target_machine_id: project.default_machine_id || undefined }),
                });
                if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error || 'Failed');
                setSnapNote('Snapshot requested — committing & pushing…');
              } catch (e: any) {
                setSnapNote(e?.message || 'Snapshot failed');
              }
              setTimeout(() => setSnapNote(''), 6000);
            }}
            title="Save the current state of this project — commit everything and push to the remote, via jj"
            className="px-3 py-1.5 rounded-lg text-xs bg-emerald-700/80 hover:bg-emerald-600 text-emerald-50 transition-colors"
          >
            ⤓ Create Snapshot
          </button>
          {snapNote && <span className="text-xs text-gray-400">{snapNote}</span>}
        </div>
      )}

      {/* Skip Permissions toggle */}
      {project.local_directory && (
        <div className="flex items-center gap-3 bg-gray-900/50 border border-gray-800 rounded-lg px-4 py-3">
          <button
            onClick={() => {
              if (!project.skip_permissions) {
                if (!confirm('WARNING: This will launch Claude with --dangerously-skip-permissions, bypassing all permission checks. Only enable this if you trust the project fully. Continue?')) return;
              }
              updateProject.mutate({ id: project.id, skip_permissions: project.skip_permissions ? 0 : 1 });
            }}
            className={`relative w-10 h-5 rounded-full transition-colors flex-shrink-0 ${
              project.skip_permissions ? 'bg-red-600' : 'bg-gray-700'
            }`}
          >
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
              project.skip_permissions ? 'translate-x-5' : 'translate-x-0.5'
            }`} />
          </button>
          <div>
            <span className={`text-sm font-medium ${project.skip_permissions ? 'text-red-400' : 'text-gray-400'}`}>
              Skip Permissions
            </span>
            <p className="text-[10px] text-gray-600">
              {project.skip_permissions
                ? 'Claude launches with --dangerously-skip-permissions'
                : 'Claude launches with standard permissions'}
            </p>
          </div>
        </div>
      )}

      {/* Isolate Project — run terminals + agents inside a per-project Docker container
          that can only see this project's files. Default off. */}
      {project.local_directory && (
        <div className="flex flex-col gap-3 bg-gray-900/50 border border-gray-800 rounded-lg px-4 py-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => updateProject.mutate({ id: project.id, isolated: project.isolated ? 0 : 1 })}
              className={`relative w-10 h-5 rounded-full transition-colors flex-shrink-0 ${
                project.isolated ? 'bg-emerald-600' : 'bg-gray-700'
              }`}
            >
              <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                project.isolated ? 'translate-x-5' : 'translate-x-0.5'
              }`} />
            </button>
            <div className="flex-1">
              <span className={`text-sm font-medium ${project.isolated ? 'text-emerald-400' : 'text-gray-400'}`}>
                Isolate Project
              </span>
              <p className="text-[10px] text-gray-600">
                Run this project's terminals and agents inside an isolated container that can only see this project's files.
              </p>
            </div>
            {/* Advanced: isolation mode, only relevant when isolated is on */}
            {project.isolated ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500 whitespace-nowrap">Mode:</span>
                <select
                  value={project.isolation_mode || 'userspace'}
                  onChange={(e) => updateProject.mutate({ id: project.id, isolation_mode: e.target.value })}
                  className="bg-gray-800 text-sm text-gray-300 rounded-lg px-3 py-1.5 border border-gray-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  title="frozen = no system installs; userspace = brew installs persist (default); apt = arbitrary apt (looser)"
                >
                  <option value="frozen">Frozen</option>
                  <option value="userspace">Userspace (default)</option>
                  <option value="apt">apt</option>
                </select>
              </div>
            ) : null}
          </div>
          {/* Pass LLM CLI credentials — only when isolated. Injects YOUR Claude Code /
              Codex / Gemini login into the box so you don't /login in each container.
              Off = clean box; log in with your own CLI creds inside it. */}
          {project.isolated ? (
            <div className="flex items-center gap-3 pl-1 border-t border-gray-800/60 pt-3">
              <button
                onClick={() => updateProject.mutate({ id: project.id, share_cli_creds: project.share_cli_creds ? 0 : 1 })}
                className={`relative w-10 h-5 rounded-full transition-colors flex-shrink-0 ${
                  project.share_cli_creds ? 'bg-emerald-600' : 'bg-gray-700'
                }`}
              >
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                  project.share_cli_creds ? 'translate-x-5' : 'translate-x-0.5'
                }`} />
              </button>
              <div className="flex-1">
                <span className={`text-sm font-medium ${project.share_cli_creds ? 'text-emerald-400' : 'text-gray-400'}`}>
                  Pass LLM CLI credentials
                </span>
                <p className="text-[10px] text-gray-600">
                  Inject your Claude Code / Codex / Gemini login into the container so CLIs are
                  already authenticated. Off: a clean box — log in with your own CLI creds inside it.
                  Your login is never shared with members' terminals.
                </p>
              </div>
            </div>
          ) : null}
          {/* Working directory inside the box — a subfolder of /workspace to start
              agents/terminals/code-server in (e.g. apps/web for a monorepo). The whole
              project is still mounted at /workspace; this only narrows the start dir. */}
          {project.isolated ? (
            <div className="flex items-center gap-3 pl-1 border-t border-gray-800/60 pt-3">
              <div className="flex-1">
                <span className="text-sm font-medium text-gray-400">Working directory</span>
                <p className="text-[10px] text-gray-600">
                  Subfolder of <code className="text-gray-500">/workspace</code> to run in (e.g.{' '}
                  <code className="text-gray-500">apps/web</code>). Blank = project root. The whole repo stays mounted.
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-sm font-mono text-gray-500 whitespace-nowrap">
                <span>/workspace/</span>
                <input
                  type="text"
                  defaultValue={project.isolation_workdir || ''}
                  placeholder=""
                  spellCheck={false}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  onBlur={(e) => {
                    // Normalise to a clean relative path; '' clears the override.
                    const next = e.target.value.trim().replace(/^\/+|\/+$/g, '');
                    if (next === (project.isolation_workdir || '')) return;
                    updateProject.mutate({ id: project.id, isolation_workdir: next || null });
                  }}
                  className="w-40 bg-gray-800 text-sm text-gray-300 rounded-lg px-2.5 py-1.5 border border-gray-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Default Agent for Prompt Execution */}
      {project.local_directory && (
        <div className="flex items-center gap-3 bg-gray-900/50 border border-gray-800 rounded-lg px-4 py-3">
          <div className="flex items-center gap-2 flex-1">
            <span className="text-xs text-gray-500 whitespace-nowrap">Default Agent:</span>
            <select
              value={project.default_agent || 'claude'}
              onChange={(e) => updateProject.mutate({ id: project.id, default_agent: e.target.value })}
              className="bg-gray-800 text-sm text-gray-300 rounded-lg px-3 py-1.5 border border-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 min-w-[180px]"
            >
              <optgroup label="Generic">
                <option value="claude">Claude Code</option>
                <option value="codex">Codex CLI</option>
                <option value="gemini">Gemini CLI</option>
              </optgroup>
              {(boardAgents as any[]).filter((a: any) => a.enabled).length > 0 && (
                <optgroup label="Board Agents">
                  {(boardAgents as any[]).filter((a: any) => a.enabled).map((a: any) => (
                    <option key={a.id} value={a.id}>{a.name} ({a.provider})</option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
          <p className="text-[10px] text-gray-600 hidden md:block">Used when no per-prompt agent is set</p>
        </div>
      )}

      {/* Prompt-Agent provider — which CLI runs the code-aware generation tasks
          (Generate README / Action Plan / Prompt / Plan). Always skip-permissions. */}
      {project.local_directory && (
        <div className="flex items-center gap-3 bg-gray-900/50 border border-gray-800 rounded-lg px-4 py-3">
          <div className="flex items-center gap-2 flex-1">
            <span className="text-xs text-gray-500 whitespace-nowrap">Prompt-Agent:</span>
            <select
              value={project.prompt_agent_provider || 'claude'}
              onChange={(e) => updateProject.mutate({ id: project.id, prompt_agent_provider: e.target.value })}
              className="bg-gray-800 text-sm text-gray-300 rounded-lg px-3 py-1.5 border border-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 min-w-[180px]"
            >
              <option value="claude">Claude Code</option>
              <option value="codex">Codex CLI</option>
              <option value="gemini">Gemini CLI</option>
            </select>
          </div>
          <p className="text-[10px] text-gray-600 hidden md:block">Provider that generates README / plans / prompts from your code</p>
        </div>
      )}

      {/* Doc Freshness (agent knowledge) */}
      {project.local_directory && (
        <DocFreshnessRow projectId={project.id} docRefreshPending={project.doc_refresh_pending} />
      )}

      {/* Agent Context */}
      {project.local_directory && (
        <AgentContext projectId={project.id} />
      )}
    </div>
  );
}

function InlineTextField({ label, value, placeholder, onSave }: {
  label: string;
  value: string;
  placeholder: string;
  onSave: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { setText(value); }, [value]);

  function handleSave() {
    if (text !== value) onSave(text.trim());
    setEditing(false);
  }

  if (editing) {
    return (
      <div className="bg-gray-900/50 border border-indigo-500/50 rounded-lg p-3 space-y-2">
        <label className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">{label}</label>
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSave(); }
            if (e.key === 'Escape') { setText(value); setEditing(false); }
          }}
          placeholder={placeholder}
          className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
          rows={2}
          autoFocus
        />
        <div className="flex gap-2 justify-end">
          <button onClick={() => { setText(value); setEditing(false); }} className="text-xs text-gray-400 hover:text-white">Cancel</button>
          <button onClick={handleSave} className="text-xs px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white">Save</button>
        </div>
      </div>
    );
  }

  return (
    <button
      onClick={() => setEditing(true)}
      className="text-left bg-gray-900/50 border border-gray-800 rounded-lg p-3 hover:border-gray-700 transition-colors w-full"
    >
      <div className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold mb-1">{label}</div>
      {value ? (
        <p className="text-sm text-gray-300 whitespace-pre-wrap">{value}</p>
      ) : (
        <p className="text-sm text-gray-600 italic">{placeholder}</p>
      )}
    </button>
  );
}

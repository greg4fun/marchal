import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useDashboard, useNudges, useStreak, useAgentRunStats, useAiSpend, useTodayTasks, useUpdateTask, useProcessInbox, useSyncAllToIdeation } from '../../hooks/useProjects';
import { ProjectCard } from './ProjectCard';
import { DashboardCoachCard } from '../Coach/DashboardCoachCard';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import { WelcomeChecklist } from '../Onboarding/WelcomeChecklist';

// Latest scheduled AI-news digest (posted into the Chairman chat by the
// master scheduler). Collapsed to the headline; full digest lives in the chat.
function AiDigestCard() {
  const { data: digests = [] } = useQuery({
    queryKey: ['chairman-digest-latest'],
    queryFn: () => api.getChairmanMessages(1, 'ai_news'),
    refetchInterval: 5 * 60_000,
  });
  const digest = digests[digests.length - 1];
  if (!digest) return null;
  const headline = String(digest.content).split('\n').find((l: string) => l.trim()) || 'AI news digest';
  const isToday = new Date(digest.created_at.replace(' ', 'T') + 'Z').toDateString() === new Date().toDateString();
  return (
    <Link
      to="/board"
      className="block bg-purple-500/10 border border-purple-500/20 rounded-lg p-4 hover:bg-purple-500/15 transition-colors"
    >
      <div className="flex items-center gap-2">
        <span>📰</span>
        <span className="text-sm font-medium text-purple-300">AI News {isToday ? 'Today' : ''}</span>
        <span className="text-xs text-gray-400 truncate flex-1">{headline}</span>
        <span className="text-[10px] text-gray-500 shrink-0">open chat →</span>
      </div>
    </Link>
  );
}

export function Dashboard() {
  const { isSuperuser } = useAuth();
  const { data, isLoading, error } = useDashboard();
  const { data: nudges } = useNudges();
  const { data: streakData } = useStreak();
  const { data: agentStats } = useAgentRunStats();
  const { data: spendData } = useAiSpend();
  const { data: todayData } = useTodayTasks();
  const updateTask = useUpdateTask();
  const processInbox = useProcessInbox();
  const [todayExpanded, setTodayExpanded] = useState(() => sessionStorage.getItem('dashboard-today-expanded') !== 'false');
  const [lastDone, setLastDone] = useState<{ id: string; title: string; source?: string } | null>(null);

  function handleDone(task: any) {
    if (task.source === 'inbox') {
      // Inbox items: mark as processed/discarded
      processInbox.mutate({ id: task.id, action: 'discard' });
    } else {
      updateTask.mutate({ id: task.id, status: 'done' });
    }
    setLastDone({ id: task.id, title: task.title, source: task.source });
    setTimeout(() => setLastDone(prev => prev?.id === task.id ? null : prev), 5000);
  }

  function handleUndo() {
    if (lastDone && lastDone.source !== 'inbox') {
      updateTask.mutate({ id: lastDone.id, status: 'todo' });
    }
    setLastDone(null);
  }
  const toggleToday = () => {
    const next = !todayExpanded;
    setTodayExpanded(next);
    sessionStorage.setItem('dashboard-today-expanded', String(next));
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-pulse text-gray-500">Loading...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center py-16 text-red-400">
        Failed to load dashboard. Is the API running?
      </div>
    );
  }

  const allProjects = data?.projects || [];
  // Top-level: projects without a parent, or parents themselves
  const topLevel = allProjects.filter((p: any) => !p.parent_id);
  // Children grouped by parent_id
  const childrenByParent = new Map<string, any[]>();
  for (const p of allProjects) {
    if (p.parent_id) {
      const list = childrenByParent.get(p.parent_id) || [];
      list.push(p);
      childrenByParent.set(p.parent_id, list);
    }
  }
  const projects = topLevel;

  // The system Inbox project always exists — an inbox-only portfolio is empty.
  if (allProjects.filter((p: any) => p.slug !== 'inbox').length === 0) {
    return <WelcomeChecklist />;
  }

  return (
    <div className="space-y-6">
      {/* Nudge notifications */}
      {nudges && nudges.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-4">
          <h3 className="text-sm font-medium text-amber-400 mb-2">Needs Attention</h3>
          <div className="space-y-1.5">
            {nudges.map((nudge: any) => (
              <Link
                key={nudge.project_id}
                to={`/project/${nudge.project_slug}`}
                className="block text-sm text-gray-300 hover:text-amber-300 transition-colors"
              >
                {nudge.message}
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Latest AI news digest */}
      <AiDigestCard />

      {/* Stats bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <StatCard label="Projects" value={data.total_projects} />
        <StatCard label="Active" value={data.active_projects} color="text-green-400" />
        <StatCard label="Neglected" value={data.neglected_projects} color="text-red-400" />
        <StatCard label="Tasks Done (7d)" value={data.tasks_completed_this_week} color="text-indigo-400" />
        <StatCard label="Streak" value={streakData?.current_streak || 0} color="text-orange-400" />
      </div>

      {/* Agent activity card */}
      {agentStats && (agentStats.completed_24h > 0 || agentStats.running > 0) && (
        <Link
          to="/agent-runs"
          className="block bg-cyan-500/10 border border-cyan-500/20 rounded-lg p-4 hover:bg-cyan-500/15 transition-colors"
        >
          <div className="flex items-center gap-2 mb-1">
            <svg className="w-4 h-4 text-cyan-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
            <h3 className="text-sm font-medium text-cyan-400">Agent Activity</h3>
          </div>
          <p className="text-sm text-gray-300">
            {agentStats.running > 0 && (
              <span className="text-blue-400">{agentStats.running} running. </span>
            )}
            {agentStats.completed_24h > 0 && (
              <span>Completed {agentStats.completed_24h} run{agentStats.completed_24h !== 1 ? 's' : ''} across {agentStats.projects_24h} project{agentStats.projects_24h !== 1 ? 's' : ''} in the last 24h. </span>
            )}
            {agentStats.failed_24h > 0 && (
              <span className="text-red-400">{agentStats.failed_24h} failed.</span>
            )}
          </p>
        </Link>
      )}

      {/* AI Spend card */}
      {spendData && spendData.total_cost > 0 && (
        <Link
          to="/spend"
          className="block bg-purple-500/10 border border-purple-500/20 rounded-lg p-4 hover:bg-purple-500/15 transition-colors"
        >
          <div className="flex items-center gap-2 mb-1">
            <svg className="w-4 h-4 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <h3 className="text-sm font-medium text-purple-400">AI Spend — {spendData.month}</h3>
          </div>
          <p className="text-sm text-gray-300">
            <span className="text-purple-400 font-medium">${spendData.total_cost.toFixed(4)}</span>
            {' '}across {spendData.by_feature.length} features.
            {' '}{((spendData.total_input_tokens + spendData.total_output_tokens) / 1000).toFixed(1)}k tokens used.
          </p>
        </Link>
      )}

      {/* Coach card */}
      <DashboardCoachCard onOpenCoach={() => window.dispatchEvent(new Event('open-coach-panel'))} />

      {/* Undo toast */}
      {lastDone && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 flex items-center gap-3 shadow-xl">
          {lastDone.source === 'inbox' ? (
            <span className="text-sm text-gray-300">Inbox item processed</span>
          ) : (
            <>
              <span className="text-sm text-gray-300">Completed: {lastDone.title.substring(0, 40)}</span>
              <button onClick={handleUndo} className="text-sm text-indigo-400 hover:text-indigo-300 font-medium">Undo</button>
            </>
          )}
        </div>
      )}

      {/* Projects header */}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-white">Projects</h2>
        {isSuperuser && <SyncAllToIdeationButton />}
      </div>

      {/* Project grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {projects.map((project: any) => {
          const children = childrenByParent.get(project.id);
          return (
            <div key={project.id}>
              <ProjectCard project={project} childCount={children?.length || project.child_count || 0} />
              {children && children.length > 0 && (
                <div className="ml-4 mt-1 space-y-1 border-l-2 border-gray-800 pl-3">
                  {children.map((child: any) => (
                    <ProjectCard key={child.id} project={child} isChild />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Today's Tasks */}
      {todayData && (todayData.overdue?.length > 0 || todayData.today?.length > 0 || todayData.tomorrow?.length > 0 || todayData.backlog?.length > 0) && (
        <div className="bg-gray-900 rounded-xl border border-gray-800 p-4">
          <button
            onClick={toggleToday}
            className="w-full flex items-center justify-between"
          >
            <h3 className="text-sm font-semibold text-white uppercase tracking-wider">
              Today's Tasks
            </h3>
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500">
                {(todayData.overdue?.length || 0) + (todayData.today?.length || 0) + (todayData.tomorrow?.length || 0) + (todayData.backlog?.length || 0)} items
              </span>
              <span className="text-gray-500 text-sm">{todayExpanded ? '▼' : '▶'}</span>
            </div>
          </button>

          {todayExpanded && <div className="space-y-3 mt-3">

          {todayData.overdue?.length > 0 && (
            <div>
              <div className="text-[10px] text-red-400 uppercase tracking-wider mb-1.5 font-semibold">Overdue</div>
              {todayData.overdue.map((t: any) => (
                <DashboardTaskItem key={t.id} task={t} onToggle={() => handleDone(t)} />
              ))}
            </div>
          )}

          {todayData.today?.length > 0 && (
            <div>
              <div className="text-[10px] text-indigo-400 uppercase tracking-wider mb-1.5 font-semibold">Today</div>
              {todayData.today.map((t: any) => (
                <DashboardTaskItem key={t.id} task={t} onToggle={() => handleDone(t)} />
              ))}
            </div>
          )}

          {todayData.tomorrow?.length > 0 && (
            <div>
              <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-semibold">Tomorrow</div>
              {todayData.tomorrow.map((t: any) => (
                <DashboardTaskItem key={t.id} task={t} onToggle={() => handleDone(t)} />
              ))}
            </div>
          )}

          {todayData.backlog?.length > 0 && (
            <div>
              <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-semibold">Backlog (incomplete)</div>
              {todayData.backlog.map((t: any) => (
                <DashboardTaskItem key={t.id} task={t} onToggle={() => handleDone(t)} />
              ))}
            </div>
          )}

          {todayData.upcoming?.length > 0 && (
            <div>
              <div className="text-[10px] text-gray-600 uppercase tracking-wider mb-1.5 font-semibold">Upcoming</div>
              {todayData.upcoming.slice(0, 5).map((t: any) => (
                <DashboardTaskItem key={t.id} task={t} onToggle={() => handleDone(t)} />
              ))}
            </div>
          )}

          </div>}
        </div>
      )}

      {/* Recently Added */}
      {todayData && (todayData.recent_tasks?.length > 0 || todayData.recent_notes?.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Recent Tasks */}
          {todayData.recent_tasks?.length > 0 && (
            <div className="bg-gray-900 rounded-xl border border-gray-800 p-4">
              <h3 className="text-sm font-semibold text-white uppercase tracking-wider mb-3">Recent Tasks</h3>
              <div className="space-y-0.5">
                {todayData.recent_tasks.map((t: any) => (
                  <DashboardTaskItem key={t.id} task={t} onToggle={() => handleDone(t)} />
                ))}
              </div>
            </div>
          )}

          {/* Recent Notes */}
          {todayData.recent_notes?.length > 0 && (
            <div className="bg-gray-900 rounded-xl border border-gray-800 p-4">
              <h3 className="text-sm font-semibold text-white uppercase tracking-wider mb-3">Recent Notes</h3>
              <div className="space-y-1.5">
                {todayData.recent_notes.map((n: any) => (
                  <Link
                    key={n.id}
                    to={`/project/${n.project_slug}`}
                    className="flex items-center gap-2 py-1.5 text-sm text-gray-300 hover:text-white transition-colors group"
                  >
                    <span className="text-xs">{n.project_icon}</span>
                    <span className="truncate flex-1">{n.content.split('\n')[0].replace(/^#+\s*/, '').substring(0, 80)}</span>
                    <span className="text-[10px] text-gray-600 shrink-0">{new Date(n.created_at).toLocaleDateString()}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SyncAllToIdeationButton() {
  const sync = useSyncAllToIdeation();
  const [msg, setMsg] = useState<string | null>(null);
  function run() {
    setMsg(null);
    sync.mutate(undefined, {
      onSuccess: (data: any) => {
        setMsg(`Synced ${data?.synced ?? 0} project${data?.synced === 1 ? '' : 's'} to Ideation ✓`);
        setTimeout(() => setMsg(null), 5000);
      },
    });
  }
  return (
    <div className="flex items-center gap-2">
      {msg && <span className="text-xs text-green-400">{msg}</span>}
      {sync.isError && <span className="text-xs text-red-400">{(sync.error as Error)?.message || 'Sync failed'}</span>}
      <button
        onClick={run}
        disabled={sync.isPending}
        className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 disabled:opacity-50 text-gray-300 text-sm transition-colors flex items-center gap-1.5"
        title="Send/update all projects in your configured Ideation instance"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
        </svg>
        {sync.isPending ? 'Syncing all…' : 'Sync all to Ideation'}
      </button>
    </div>
  );
}

function StatCard({ label, value, color = 'text-white' }: { label: string; value: number; color?: string }) {
  return (
    <div className="bg-gray-900 rounded-xl border border-gray-800 px-4 py-3">
      <div className="text-xs text-gray-500 uppercase tracking-wider">{label}</div>
      <div className={`text-2xl font-bold ${color}`}>{value}</div>
    </div>
  );
}

const PRIORITY_COLORS: Record<string, string> = {
  critical: 'text-red-400',
  high: 'text-orange-400',
  medium: 'text-yellow-400',
  low: 'text-blue-400',
  someday: 'text-gray-500',
};

function DashboardTaskItem({ task, onToggle }: { task: any; onToggle: () => void }) {
  const [justDone, setJustDone] = useState(false);
  return (
    <div className={`transition-opacity ${justDone ? 'opacity-40' : ''}`}>
      <div className="flex items-start gap-3 py-1.5 group">
        <button
          onClick={() => { setJustDone(true); onToggle(); }}
          className={`w-4 h-4 rounded border-2 flex-shrink-0 transition-all mt-0.5 ${justDone ? 'bg-indigo-500 border-indigo-500' : 'border-gray-600 hover:border-indigo-500'}`}
        />
        <div className="flex-1 min-w-0">
          {task.project_slug ? (
            <Link to={`/project/${task.project_slug}`} className="text-sm text-gray-300 hover:text-white transition-colors">
              <span className="text-xs mr-1">{task.project_icon}</span>
              {task.title}
            </Link>
          ) : (
            <span className="text-sm text-gray-300">{task.title}</span>
          )}
          <div className="flex items-center gap-2 mt-0.5">
            <span className={`text-[10px] ${PRIORITY_COLORS[task.priority] || 'text-gray-500'}`}>{task.priority}</span>
            {task.due_date && <span className="text-[10px] text-gray-600 font-mono">{task.due_date}</span>}
            {task.project_name && <span className="text-[10px] text-gray-600">{task.project_name}</span>}
            {task.is_next_action === 1 && <span className="text-[10px] text-indigo-400">next action</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

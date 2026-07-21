import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { StatusBadge } from '../Shared/StatusBadge';
import { HealthIndicator } from './HealthIndicator';
import { getHealthColor } from '../../lib/health';
import { useUpdateProject, useCreateNote, useCreateTask, useSyncState, useMachines } from '../../hooks/useProjects';
import { ProjectEndpoints } from '../Project/ProjectEndpoints';

interface ProjectCardProps {
  project: any;
  childCount?: number;
  isChild?: boolean;
}

const STATUSES = ['idea', 'exploring', 'building', 'launched', 'paused', 'abandoned', 'parked', 'hidden'];

export function ProjectCard({ project, childCount = 0, isChild = false }: ProjectCardProps) {
  const health = getHealthColor(project.last_activity_at);
  const tasksDone = project.completed_task_count || 0;
  const tasksTotal = project.task_count || 0;
  const taskPercent = tasksTotal > 0 ? Math.round((tasksDone / tasksTotal) * 100) : 0;
  const navigate = useNavigate();
  const updateProject = useUpdateProject();
  const createNote = useCreateNote();
  const createTask = useCreateTask();

  const { data: syncStates = [] } = useSyncState({ project_id: project.id });
  const { data: machines = [] } = useMachines();
  const [showQuickNote, setShowQuickNote] = useState(false);
  const [showQuickTask, setShowQuickTask] = useState(false);
  const [showStatusMenu, setShowStatusMenu] = useState(false);
  const [quickInput, setQuickInput] = useState('');

  // Sync indicator
  const activeSyncs = syncStates.filter((s: any) => s.status !== 'idle');
  const hasConflict = syncStates.some((s: any) => s.status === 'conflict');
  const hasSyncError = syncStates.some((s: any) => s.status === 'error');
  const isSyncing = syncStates.some((s: any) => s.status === 'pushing' || s.status === 'pulling');

  async function handleQuickNote(e: React.FormEvent) {
    e.preventDefault();
    if (!quickInput.trim()) return;
    await createNote.mutateAsync({ projectId: project.id, content: quickInput.trim() });
    setQuickInput('');
    setShowQuickNote(false);
  }

  async function handleQuickTask(e: React.FormEvent) {
    e.preventDefault();
    if (!quickInput.trim()) return;
    await createTask.mutateAsync({ projectId: project.id, title: quickInput.trim() });
    setQuickInput('');
    setShowQuickTask(false);
  }

  async function handleStatusChange(status: string) {
    await updateProject.mutateAsync({ id: project.id, status });
    setShowStatusMenu(false);
  }

  // Compact card for child projects
  if (isChild) {
    return (
      <motion.div
        initial={{ opacity: 0, x: -5 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.15 }}
      >
        <Link
          to={`/project/${project.slug}`}
          className="flex items-center gap-2 bg-gray-900/50 rounded-lg border border-gray-800/50 hover:border-gray-700 px-3 py-2 transition-all group"
        >
          <span className="text-base">{project.icon}</span>
          <span className="text-sm font-medium text-gray-300 group-hover:text-indigo-400 truncate">{project.name}</span>
          <StatusBadge status={project.status} />
          <HealthIndicator lastActivityAt={project.last_activity_at} />
        </Link>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ y: -2 }}
      transition={{ duration: 0.2 }}
      className={health.days >= 30 ? 'opacity-60' : ''}
    >
      <div
        className="bg-gray-900 rounded-xl border border-gray-800 hover:border-gray-700 p-5 transition-all group"
        style={{ borderLeftColor: project.color, borderLeftWidth: '3px' }}
      >
        <Link to={`/project/${project.slug}`}>
          <div className="flex items-start justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="text-2xl">{project.icon}</span>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-white group-hover:text-indigo-400 transition-colors">
                    {project.name}
                  </h3>
                  {childCount > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 font-medium">
                      {childCount} sub
                    </span>
                  )}
                </div>
                {project.tagline && (
                  <p className="text-xs text-gray-500 mt-0.5 line-clamp-1">{project.tagline}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {isSyncing && (
                <span className="text-blue-400" title="Syncing...">
                  <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                </span>
              )}
              {hasConflict && (
                <span className="text-amber-400 text-xs" title="Git conflict detected">&#9888;</span>
              )}
              {hasSyncError && !hasConflict && (
                <span className="text-red-400 text-xs" title="Sync error">&#10007;</span>
              )}
              <HealthIndicator lastActivityAt={project.last_activity_at} />
            </div>
          </div>

          <div className="flex items-center gap-2 mb-3">
            <StatusBadge status={project.status} />
          </div>
        </Link>

        {/* Auto-suggest park for 30+ day inactive projects */}
        {health.days >= 30 && project.status !== 'parked' && project.status !== 'abandoned' && (
          <button
            onClick={() => handleStatusChange('parked')}
            className="w-full mb-3 px-3 py-1.5 rounded-lg bg-gray-800 border border-gray-700 text-xs text-gray-400 hover:text-yellow-400 hover:border-yellow-500/30 transition-colors"
          >
            Inactive for {health.days}d — Park this project?
          </button>
        )}

        {/* Task progress */}
        {tasksTotal > 0 && (
          <div className="mt-1">
            <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
              <span>{tasksDone}/{tasksTotal} tasks</span>
              <span>{taskPercent}%</span>
            </div>
            <div className="w-full h-1.5 bg-gray-800 rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${taskPercent}%`,
                  backgroundColor: project.color,
                }}
              />
            </div>
          </div>
        )}

        {/* Notes count */}
        {(project.note_count > 0 || project.github_last_commit_msg) && (
          <div className="mt-3 flex items-center gap-3 text-xs text-gray-500">
            {project.note_count > 0 && <span>{project.note_count} notes</span>}
            {project.github_last_commit_msg && (
              <span className="truncate" title={project.github_last_commit_msg}>
                git: {project.github_last_commit_msg}
              </span>
            )}
          </div>
        )}

        {/* Quick action buttons */}
        <div className="mt-3 flex items-center gap-1.5 pt-2 border-t border-gray-800/50">
          <QuickActionBtn
            label="+ Note"
            active={showQuickNote}
            onClick={() => { setShowQuickNote(!showQuickNote); setShowQuickTask(false); setShowStatusMenu(false); setQuickInput(''); }}
          />
          <QuickActionBtn
            label="+ Task"
            active={showQuickTask}
            onClick={() => { setShowQuickTask(!showQuickTask); setShowQuickNote(false); setShowStatusMenu(false); setQuickInput(''); }}
          />
          <div className="relative">
            <QuickActionBtn
              label="Status"
              active={showStatusMenu}
              onClick={() => { setShowStatusMenu(!showStatusMenu); setShowQuickNote(false); setShowQuickTask(false); }}
            />
            {showStatusMenu && (
              <div className="absolute bottom-full left-0 mb-1 bg-gray-800 border border-gray-700 rounded-lg p-1 shadow-xl z-10 min-w-[120px]">
                {STATUSES.map((s) => (
                  <button
                    key={s}
                    onClick={() => handleStatusChange(s)}
                    className={`block w-full text-left px-3 py-1.5 text-xs rounded hover:bg-gray-700 transition-colors ${
                      project.status === s ? 'text-indigo-400' : 'text-gray-300'
                    }`}
                  >
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </button>
                ))}
              </div>
            )}
          </div>
          {/* Local dev + production "open" buttons (outside the card Link) */}
          <div className="ml-auto flex items-center gap-1.5">
            <ProjectEndpoints project={project} machines={machines} compact />
          </div>
        </div>

        {/* Quick note/task inline form */}
        {(showQuickNote || showQuickTask) && (
          <form onSubmit={showQuickNote ? handleQuickNote : handleQuickTask} className="mt-2">
            <input
              autoFocus
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              placeholder={showQuickNote ? 'Write a note...' : 'Task title...'}
              className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              onKeyDown={(e) => { if (e.key === 'Escape') { setShowQuickNote(false); setShowQuickTask(false); } }}
            />
          </form>
        )}
      </div>
    </motion.div>
  );
}

function QuickActionBtn({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
        active
          ? 'bg-indigo-600 text-white'
          : 'bg-gray-800 text-gray-500 hover:text-gray-300 hover:bg-gray-700'
      }`}
    >
      {label}
    </button>
  );
}

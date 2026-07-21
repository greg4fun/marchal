import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useDashboard } from '../../hooks/useProjects';
import { getProjectUsage } from '../../lib/projectUsage';

// Hover-popover shown under the "List" nav item. Lists all projects with the
// recently-worked-on ones at the top and the rest ranked by "most used".
// Clicking the nav item itself still navigates to /list (handled by the caller).
export function ProjectListPopover({ onNavigate }: { onNavigate?: () => void }) {
  const { data, isLoading } = useDashboard();

  const { recent, mostUsed } = useMemo(() => {
    const projects: any[] = (data?.projects || []).filter((p: any) => !p.archived_at);
    const usage = getProjectUsage();

    const recencyMs = (p: any) => {
      const t = p.last_activity_at || p.updated_at;
      return t ? new Date(t).getTime() : 0;
    };

    // Top: most recently worked on.
    const recent = [...projects]
      .sort((a, b) => recencyMs(b) - recencyMs(a))
      .slice(0, 5);
    const recentIds = new Set(recent.map(p => p.id));

    // Below: everything else, ranked by usage count (then recency as tiebreak).
    const mostUsed = projects
      .filter(p => !recentIds.has(p.id))
      .sort((a, b) => {
        const ua = usage[a.slug] || 0;
        const ub = usage[b.slug] || 0;
        if (ub !== ua) return ub - ua;
        return recencyMs(b) - recencyMs(a);
      });

    return { recent, mostUsed };
  }, [data]);

  return (
    <div className="absolute left-0 top-full mt-1 w-72 bg-gray-900 border border-gray-800 rounded-xl shadow-xl z-50 overflow-hidden">
      {isLoading ? (
        <div className="px-4 py-6 text-sm text-gray-500 text-center">Loading…</div>
      ) : recent.length === 0 ? (
        <div className="px-4 py-6 text-sm text-gray-500 text-center">No projects yet</div>
      ) : (
        <div className="max-h-[70vh] overflow-y-auto py-1">
          <Section title="Recently worked on">
            {recent.map(p => (
              <ProjectRow key={p.id} project={p} onNavigate={onNavigate} />
            ))}
          </Section>
          {mostUsed.length > 0 && (
            <Section title="Most used">
              {mostUsed.map(p => (
                <ProjectRow key={p.id} project={p} onNavigate={onNavigate} />
              ))}
            </Section>
          )}
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="py-1">
      <div className="px-4 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
        {title}
      </div>
      {children}
    </div>
  );
}

function ProjectRow({ project, onNavigate }: { project: any; onNavigate?: () => void }) {
  return (
    <Link
      to={`/project/${project.slug}`}
      onClick={onNavigate}
      className="flex items-center gap-2.5 px-4 py-2 text-sm text-gray-300 hover:bg-gray-800 hover:text-white transition-colors"
    >
      <span className="text-base leading-none">{project.icon || '📁'}</span>
      <span className="flex-1 truncate">{project.name}</span>
      <span className="text-[10px] text-gray-500 uppercase tracking-wide">{project.status}</span>
    </Link>
  );
}

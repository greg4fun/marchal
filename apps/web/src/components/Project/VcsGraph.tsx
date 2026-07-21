import { useCallback, useEffect, useRef, useState } from 'react';
import { authApi, type VcsCommit } from '../../lib/api';
import { GitGraphDiagram } from './GitGraphDiagram';

interface Project { id: string; slug: string; default_machine_id?: string | null; }

// "Git Tree" tab — shows the project's commit graph (jj log + git --graph) as
// produced by the fleet agent on the project's Execution Target machine. Polls
// while mounted so it stays live (e.g. right after you Create a snapshot).
export function VcsGraph({ project, machines = [] }: { project: Project; machines?: any[] }) {
  const [content, setContent] = useState<string | null>(null);
  const [commits, setCommits] = useState<VcsCommit[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [machineId, setMachineId] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [hasMachine, setHasMachine] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval>>();

  const poll = useCallback(async () => {
    try {
      const r = await authApi.getVcsGraph(project.id);
      setContent(r.content);
      setCommits(r.commits || []);
      setError(r.error);
      setMachineId(r.machine_id);
      setUpdatedAt(r.updated_at);
      setPending(r.pending);
      setHasMachine(r.has_online_machine);
      setLoadErr(null);
    } catch (e: any) {
      setLoadErr(e?.message || 'Failed to load the commit graph.');
    }
  }, [project.id]);

  useEffect(() => {
    poll();
    timer.current = setInterval(poll, 3500);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [poll]);

  const machineName = machines.find((m: any) => m.id === machineId)?.display_name || machineId;
  const updatedLabel = updatedAt ? new Date(updatedAt.replace(' ', 'T') + 'Z').toLocaleTimeString() : null;

  return (
    <div className="flex flex-col h-[calc(100vh-20rem)] min-h-[360px]">
      <div className="flex items-center justify-between px-3 py-2 bg-gray-900 border border-gray-800 rounded-t-lg">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-2 h-2 rounded-full shrink-0 ${pending ? 'bg-yellow-400 animate-pulse' : content ? 'bg-green-400' : 'bg-gray-500'}`} />
          <span className="text-xs font-medium text-gray-300">Git Tree</span>
          {machineName && <><span className="text-gray-700 mx-1">·</span><span className="text-xs text-gray-500 truncate">{machineName}</span></>}
          {updatedLabel && <span className="ml-2 text-[10px] text-gray-600">updated {updatedLabel}</span>}
        </div>
        <button onClick={poll} className="text-xs px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors">
          Refresh
        </button>
      </div>

      {loadErr && <div className="px-3 py-2 bg-red-950/40 border-x border-red-900/50 text-xs text-red-300">{loadErr}</div>}
      {error && <div className="px-3 py-2 bg-amber-950/40 border-x border-amber-900/50 text-xs text-amber-300">Agent: {error}</div>}

      {/* Text log (jj log + git --graph) */}
      <pre className="bg-[#0a0a0f] border-x border-gray-800 overflow-auto m-0 px-3 py-2 text-[12.5px] leading-[1.5] text-gray-200 font-mono whitespace-pre"
        style={{ height: '38%', minHeight: 140, tabSize: 2 }}>
        {content
          ? content
          : !hasMachine
            ? 'No online fleet machine to read the repo. Bring a machine online (it must have this project checked out).'
            : pending
              ? 'Asking the fleet agent for the commit graph…'
              : 'Waiting for the fleet agent…'}
      </pre>

      {/* Graphical commit-graph diagram, below the text */}
      <div className="flex items-center gap-2 px-3 py-1 bg-gray-900 border-x border-t border-gray-800 text-[11px] text-gray-500">
        <span className="text-gray-400 font-medium">Diagram</span>
        <span>· commit graph across all branches{commits.length ? ` · ${commits.length} commits` : ''}</span>
      </div>
      <div className="flex-1 bg-[#0a0a0f] border-x border-b border-gray-800 rounded-b-lg overflow-auto" style={{ minHeight: 160 }}>
        {commits.length
          ? <GitGraphDiagram commits={commits} />
          : <div className="p-3 text-xs text-gray-600">{pending ? 'Building the diagram…' : 'No commits to draw yet.'}</div>}
      </div>

      <p className="text-[11px] text-gray-600 px-1 pt-1.5">
        Text: <span className="text-gray-400">jj log</span> (change graph + bookmarks) + <span className="text-gray-400">git log --graph</span>. Diagram: every commit is a node, lines are parent links. Read-only — run <span className="text-gray-400">Create snapshot</span> to add a commit.
      </p>
    </div>
  );
}

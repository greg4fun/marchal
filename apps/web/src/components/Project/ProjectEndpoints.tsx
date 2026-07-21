import { useState } from 'react';
import { localUrlForProject, autoLocalUrlForProject, localPortForProject } from '../../lib/endpoints';
import { useUpdateProject } from '../../hooks/useProjects';

function ExternalIcon() {
  return (
    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
    </svg>
  );
}

interface Props {
  project: any;
  machines: any[];
  // compact = small pill buttons for dashboard cards; default = full endpoints bar.
  compact?: boolean;
  // editable = show an inline editor (pencil) to set manual local/production URLs.
  // Only meaningful for the non-compact bar variant.
  editable?: boolean;
}

// Surfaces a project's local dev server (http://<machine LAN IP>:<port>) and its
// Cloudflare Pages production URL as "open in new tab" buttons. Both can be set
// manually via the inline editor; a blank local URL falls back to auto-detection
// and a blank production URL falls back to whatever the deploy auto-captures.
export function ProjectEndpoints({ project, machines, compact = false, editable = false }: Props) {
  const updateProject = useUpdateProject();
  const [editing, setEditing] = useState(false);
  const [localInput, setLocalInput] = useState('');
  const [prodInput, setProdInput] = useState('');

  const port = localPortForProject(project);
  const localUrl = localUrlForProject(project, machines);
  const autoUrl = autoLocalUrlForProject(project, machines);
  const prodUrl: string | null = project.prod_url || null;
  const localIsManual = !!(project.local_url && project.local_url.trim());

  function startEditing() {
    setLocalInput(project.local_url || '');
    setProdInput(project.prod_url || '');
    setEditing(true);
  }

  async function save() {
    await updateProject.mutateAsync({
      id: project.id,
      local_url: localInput.trim() || null,
      prod_url: prodInput.trim() || null,
    });
    setEditing(false);
  }

  if (compact) {
    return (
      <>
        <a
          href={localUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={`Open local app — ${localUrl}`}
          onClick={(e) => e.stopPropagation()}
          className="px-2.5 py-1 rounded-md text-xs font-medium bg-gray-800 text-emerald-400/90 hover:text-emerald-300 hover:bg-gray-700 transition-colors flex items-center gap-1"
        >
          <ExternalIcon /> {localIsManual ? 'Local' : `:${port}`}
        </a>
        {prodUrl && (
          <a
            href={prodUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={`Open production — ${prodUrl}`}
            onClick={(e) => e.stopPropagation()}
            className="px-2.5 py-1 rounded-md text-xs font-medium bg-gray-800 text-indigo-400 hover:text-indigo-300 hover:bg-gray-700 transition-colors flex items-center gap-1"
          >
            <ExternalIcon /> Prod
          </a>
        )}
      </>
    );
  }

  if (editing) {
    return (
      <div className="flex flex-col gap-2 bg-gray-900/50 border border-gray-800 rounded-lg px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500 w-24 shrink-0">Local URL</span>
          <input
            value={localInput}
            onChange={(e) => setLocalInput(e.target.value)}
            placeholder={`Auto: ${autoUrl}`}
            className="flex-1 bg-gray-800 rounded-lg px-3 py-1.5 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500 w-24 shrink-0">Production URL</span>
          <input
            value={prodInput}
            onChange={(e) => setProdInput(e.target.value)}
            placeholder="https://your-project.pages.dev (auto-filled on deploy)"
            className="flex-1 bg-gray-800 rounded-lg px-3 py-1.5 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={save}
            disabled={updateProject.isPending}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm disabled:opacity-50"
          >
            {updateProject.isPending ? 'Saving…' : 'Save'}
          </button>
          <button onClick={() => setEditing(false)} className="px-3 py-1.5 rounded-lg text-gray-400 hover:text-white text-sm">
            Cancel
          </button>
          <span className="text-xs text-gray-600">Leave a field blank to use automatic detection.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-gray-900/50 border border-gray-800 rounded-lg px-4 py-2.5">
      <span className="text-xs text-gray-500">Endpoints:</span>
      <div className="flex items-center gap-2">
        <a
          href={localUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-emerald-400 text-sm font-medium transition-colors flex items-center gap-1.5"
        >
          <ExternalIcon /> Open Local
        </a>
        <span className="text-xs text-gray-600 font-mono">{localUrl}</span>
        {localIsManual && <span className="text-[10px] text-gray-600 uppercase tracking-wide">manual</span>}
      </div>
      <div className="flex items-center gap-2">
        {prodUrl ? (
          <>
            <a
              href={prodUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors flex items-center gap-1.5"
            >
              <ExternalIcon /> Open Production
            </a>
            <span className="text-xs text-gray-600 font-mono">{prodUrl}</span>
          </>
        ) : (
          <span className="text-xs text-gray-600">No production URL set</span>
        )}
      </div>
      {editable && (
        <button
          onClick={startEditing}
          title="Set manual local / production URLs"
          className="ml-auto px-2.5 py-1 rounded-md text-xs font-medium bg-gray-800 text-gray-400 hover:text-gray-200 hover:bg-gray-700 transition-colors flex items-center gap-1.5"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
          Edit URLs
        </button>
      )}
    </div>
  );
}

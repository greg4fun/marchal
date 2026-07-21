import { useState } from 'react';
import { useBrowserJobs, useCreateBrowserJob } from '../../hooks/useProjects';

const PROVIDERS = [
  { value: 'claude', label: 'Claude (claude.ai)' },
  { value: 'chatgpt', label: 'ChatGPT (chatgpt.com)' },
  { value: 'gemini', label: 'Gemini (gemini.google.com)' },
];

// Provider-specific execution modes. Each maps to a composer toggle the browser
// extension clicks before submitting. Keep in sync with BROWSER_MODES_BY_PROVIDER
// in the API and the toggle logic in the extension's content.js.
const MODE_LABELS: Record<string, string> = {
  default: 'Standard',
  search: 'Web search',
  research: 'Deep research',
  image: 'Image generation',
};
const MODES_BY_PROVIDER: Record<string, string[]> = {
  claude: ['default', 'research'],
  chatgpt: ['default', 'search', 'research', 'image'],
  gemini: ['default', 'research', 'image'],
};

const STATUS_STYLE: Record<string, string> = {
  queued: 'bg-gray-700 text-gray-300',
  running: 'bg-blue-500/20 text-blue-300',
  done: 'bg-green-500/20 text-green-300',
  error: 'bg-red-500/20 text-red-300',
};

function defaultProvider(project: any): string {
  const a = project?.default_agent;
  return PROVIDERS.some((p) => p.value === a) ? a : 'claude';
}

export function ProjectWebAITab({ project }: { project: any }) {
  const [provider, setProvider] = useState(() => defaultProvider(project));
  const [mode, setMode] = useState('default');
  const [prompt, setPrompt] = useState('');
  const [writeToDisk, setWriteToDisk] = useState(true);
  const { data: jobs = [], isLoading } = useBrowserJobs(project.id);
  const createJob = useCreateBrowserJob();

  const modes = MODES_BY_PROVIDER[provider] || ['default'];

  // Switching providers may invalidate the selected mode (e.g. Claude has no
  // image generation) — fall back to Standard when that happens.
  function changeProvider(next: string) {
    setProvider(next);
    if (!(MODES_BY_PROVIDER[next] || ['default']).includes(mode)) setMode('default');
  }

  async function send() {
    const text = prompt.trim();
    if (!text) return;
    await createJob.mutateAsync({ project_id: project.id, provider, prompt: text, mode, write_to_disk: writeToDisk });
    setPrompt('');
  }

  return (
    <div className="space-y-4">
      <div className="bg-gray-900/50 border border-gray-800 rounded-lg p-4 text-sm text-gray-400">
        Sends your prompt to a logged-in web LLM via the <span className="text-gray-200 font-medium">marshal browser extension</span>,
        scrapes the response, saves it as a project note{writeToDisk ? ', and writes a timestamped ' : ''}
        {writeToDisk && <code className="text-gray-300">WEB_AI_RESEARCH_*.md</code>}
        {writeToDisk ? ' into the project directory.' : '.'}
        <div className="mt-1 text-xs text-gray-600">
          The extension must be installed, configured with your API token, and running in a Chrome where you're signed in to the chosen site.
          Modes (Web search / Deep research / Image) click the matching composer toggle before sending — if a toggle can't be found,
          the prompt still runs in standard mode and the response notes it.
        </div>
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <select
            value={provider}
            onChange={(e) => changeProvider(e.target.value)}
            className="bg-gray-800 text-sm text-gray-200 rounded-lg px-3 py-1.5 border border-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {PROVIDERS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            title="Execution mode — clicks the matching composer toggle before sending"
            className="bg-gray-800 text-sm text-gray-200 rounded-lg px-3 py-1.5 border border-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {modes.map((m) => <option key={m} value={m}>{MODE_LABELS[m] || m}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-gray-400 cursor-pointer">
            <input type="checkbox" checked={writeToDisk} onChange={(e) => setWriteToDisk(e.target.checked)} className="accent-indigo-500" />
            Save .md file to project
          </label>
        </div>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') send(); }}
          placeholder="Ask the web LLM anything… (⌘/Ctrl+Enter to send)"
          rows={5}
          className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
        />
        <div className="flex items-center gap-3">
          <button
            onClick={send}
            disabled={!prompt.trim() || createJob.isPending}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium disabled:opacity-50"
          >
            {createJob.isPending ? 'Queuing…' : 'Send to Web AI'}
          </button>
          {createJob.isError && <span className="text-xs text-red-400">{(createJob.error as any)?.message || 'Failed to queue'}</span>}
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-medium text-gray-400">Recent jobs</h3>
        {isLoading && <p className="text-sm text-gray-600">Loading…</p>}
        {!isLoading && jobs.length === 0 && <p className="text-sm text-gray-600">No jobs yet.</p>}
        {jobs.map((job: any) => (
          <div key={job.id} className="bg-gray-900 border border-gray-800 rounded-lg p-4 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${STATUS_STYLE[job.status] || 'bg-gray-700 text-gray-300'}`}>
                {job.status}
              </span>
              <span className="text-xs text-gray-500 uppercase tracking-wide">{job.provider}</span>
              {job.mode && job.mode !== 'default' && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 font-medium">
                  {MODE_LABELS[job.mode] || job.mode}
                </span>
              )}
              <span className="text-xs text-gray-600">{job.created_at}</span>
              {job.file_path && <span className="text-xs text-emerald-500/80 font-mono ml-auto">{job.file_path}</span>}
            </div>
            <p className="text-sm text-gray-300 whitespace-pre-wrap line-clamp-3">{job.prompt}</p>
            {job.status === 'error' && <p className="text-sm text-red-400">{job.error}</p>}
            {job.status === 'running' && <p className="text-sm text-blue-300">Running in the browser extension…</p>}
            {job.response && (
              <details className="mt-1">
                <summary className="text-xs text-indigo-400 cursor-pointer hover:underline">Show response</summary>
                <pre className="mt-2 text-sm text-gray-200 whitespace-pre-wrap font-sans bg-gray-950/60 rounded-lg p-3 border border-gray-800 max-h-96 overflow-auto">{job.response}</pre>
              </details>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

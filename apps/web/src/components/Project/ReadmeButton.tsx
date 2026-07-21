import { useState } from 'react';
import { useReadme, useGenerateReadme } from '../../hooks/useProjects';
import { api } from '../../lib/api';

// "Create README" button. Generation is scheduled to the prompt agent (the local
// fleet CLI agent, which has full repo file access) — the Worker makes no paid
// Anthropic API call. The agent explores the repo, writes README.md +
// README.html into the project directory, and auto-commits.
export function ReadmeButton({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const { data, isLoading } = useReadme(projectId);
  const generate = useGenerateReadme();

  const exists = !!data?.exists;
  const inProgress = !!data?.in_progress;
  const status: string | null = data?.queue_status || null;
  const done = status === 'done';
  const failed = status === 'error' || !!data?.error;

  const label = inProgress ? 'Generating…' : exists ? 'README' : 'Create README';

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm transition-colors flex items-center gap-1.5"
        title="Generate README.md + README.html via the prompt agent (no paid API)"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
        {label}
        {inProgress && <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4" onClick={() => setOpen(false)}>
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" />
          <div
            className="relative w-full max-w-xl flex flex-col bg-gray-900 border border-gray-800 rounded-xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-800">
              <h2 className="text-lg font-semibold text-white">Create README</h2>
              <button onClick={() => setOpen(false)} className="text-gray-500 hover:text-white text-sm">✕</button>
            </div>

            <div className="px-5 py-4 space-y-4">
              <p className="text-sm text-gray-400">
                Generation runs on the <span className="text-gray-300">prompt agent</span> (your fleet CLI agent with full
                file access) — no paid API call. It explores the repo and writes{' '}
                <code className="text-gray-300">README.md</code> + <code className="text-gray-300">README.html</code> into
                the project directory, then commits them automatically.
              </p>

              {isLoading ? (
                <p className="text-gray-500 text-sm">Loading status…</p>
              ) : (
                <div className="text-sm">
                  {!exists && <p className="text-gray-500">No README has been generated yet.</p>}

                  {inProgress && (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-900/30 text-blue-300 border border-blue-800/50">
                      <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
                      Generating via the prompt agent… (status: {status})
                    </div>
                  )}

                  {done && (
                    <div className="px-3 py-2 rounded-lg bg-green-900/30 text-green-300 border border-green-800/50">
                      ✓ README.md & README.html written to the project repo and committed
                      {data?.completed_at && <> · {new Date(data.completed_at).toLocaleString()}</>}
                    </div>
                  )}

                  {failed && (
                    <div className="px-3 py-2 rounded-lg bg-red-900/30 text-red-300 border border-red-800/50">
                      Generation failed{data?.error ? `: ${data.error}` : ''}. You can try again below.
                    </div>
                  )}

                  {data?.run_summary && (
                    <details className="mt-3">
                      <summary className="text-xs text-gray-500 cursor-pointer hover:text-gray-300">Agent run summary</summary>
                      <pre className="mt-2 text-xs text-gray-400 bg-gray-950 border border-gray-800 rounded-lg p-3 whitespace-pre-wrap break-words">{data.run_summary}</pre>
                    </details>
                  )}
                  <p className="text-xs text-gray-600 mt-3">Full output is in the project's <span className="text-gray-400">Agent Runs</span> tab.</p>
                </div>
              )}

              {generate.isError && (
                <p className="text-red-400 text-sm">{(generate.error as Error)?.message || 'Could not schedule generation'}</p>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={() => generate.mutate(projectId)}
                  disabled={generate.isPending || inProgress}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium transition-colors"
                >
                  {generate.isPending ? 'Scheduling…' : inProgress ? 'Generating…' : exists ? 'Regenerate' : 'Generate README'}
                </button>
                {data?.html_available && (
                  <a
                    href={api.readmeHtmlUrl(projectId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-sm font-medium transition-colors flex items-center gap-1.5"
                    title="Open the generated README.html in a new browser tab"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                    </svg>
                    Show
                  </a>
                )}
                {generate.isSuccess && !inProgress && (
                  <span className="text-xs text-gray-500">Scheduled — the agent will pick it up shortly.</span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

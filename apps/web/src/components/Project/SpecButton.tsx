import { useState } from 'react';
import { useSpecStatus, useGenerateSpec } from '../../hooks/useProjects';

// "Create SPEC" button. Bootstraps the living SPEC.md via the prompt agent (the
// local fleet CLI agent, no paid API call): it explores the repo and writes
// SPEC.md (Goal / Problem / Solution / Capabilities / Architecture / Recent
// decisions) to the repo root. After that, every normal agent run is told to
// keep the file current, and marshal imports it back after each run.
export function SpecButton({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const { data, isLoading } = useSpecStatus(projectId);
  const generate = useGenerateSpec();

  const specExists = !!data?.spec_exists;
  const inProgress = !!data?.in_progress;
  const status: string | null = data?.queue_status || null;
  const done = status === 'done';
  const failed = status === 'error' || !!data?.error;

  const label = inProgress ? 'Generating…' : specExists ? 'SPEC' : 'Create SPEC';

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm transition-colors flex items-center gap-1.5"
        title="Generate the living SPEC.md via the prompt agent (no paid API)"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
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
              <h2 className="text-lg font-semibold text-white">Living SPEC.md</h2>
              <button onClick={() => setOpen(false)} className="text-gray-500 hover:text-white text-sm">✕</button>
            </div>

            <div className="px-5 py-4 space-y-4">
              <p className="text-sm text-gray-400">
                Bootstraps <code className="text-gray-300">SPEC.md</code> at the repo root via the{' '}
                <span className="text-gray-300">prompt agent</span> — Goal, Problem, Solution, Capabilities,
                Architecture, Recent decisions. Afterwards every agent run keeps it current automatically, and
                Goal/Problem/Solution stay editable on this page. Bootstrapping replaces any free-form spec text
                stored for this project.
              </p>

              {isLoading ? (
                <p className="text-gray-500 text-sm">Loading status…</p>
              ) : (
                <div className="text-sm">
                  {!specExists && !inProgress && <p className="text-gray-500">No living SPEC.md yet.</p>}

                  {inProgress && (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-900/30 text-blue-300 border border-blue-800/50">
                      <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
                      Generating via the prompt agent… (status: {status})
                    </div>
                  )}

                  {done && specExists && (
                    <div className="px-3 py-2 rounded-lg bg-green-900/30 text-green-300 border border-green-800/50">
                      ✓ SPEC.md written to the project repo and imported into marshal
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
                  {generate.isPending ? 'Scheduling…' : inProgress ? 'Generating…' : specExists ? 'Regenerate' : 'Generate SPEC'}
                </button>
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

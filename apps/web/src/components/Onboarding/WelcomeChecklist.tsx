import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useCapabilities } from '../../hooks/useCapabilities';

// First-run welcome: shown by the Dashboard when no real projects exist yet.
// Three ways in — create a project, meet the Board (zero-setup wow demo), or
// connect a fleet machine — plus optional demo data so every page renders
// populated. Everything here works without any API key.

function CopyBlock({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative mt-3">
      <pre className="bg-gray-950 border border-gray-800 rounded-lg p-3 text-xs text-gray-300 font-mono overflow-x-auto whitespace-pre-wrap">{text}</pre>
      <button
        onClick={() => {
          navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        className="absolute top-2 right-2 px-2 py-1 rounded text-[10px] bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
      >
        {copied ? 'Copied!' : 'Copy'}
      </button>
    </div>
  );
}

export function WelcomeChecklist() {
  const { data: caps } = useCapabilities();
  const queryClient = useQueryClient();
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);

  async function loadDemoData() {
    setSeeding(true);
    setSeedError(null);
    try {
      const res = await fetch('/api/system/seed-demo', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || (body && body.seeded === false)) {
        setSeedError(body?.reason || body?.error || 'Demo data unavailable on this deployment');
      } else {
        queryClient.invalidateQueries();
      }
    } catch {
      setSeedError('Demo data unavailable on this deployment');
    } finally {
      setSeeding(false);
    }
  }

  const agentCli = caps?.claude ? 'claude' : caps?.codex ? 'codex' : caps?.agy ? 'agy' : caps?.gemini ? 'gemini' : null;

  return (
    <div className="max-w-3xl mx-auto py-10">
      <div className="text-center mb-10">
        <div className="text-6xl mb-4">🚀</div>
        <h2 className="text-2xl font-bold text-white mb-2">Welcome to marshal</h2>
        <p className="text-gray-400">
          Mission control for your projects and the AI agents that build them. Three ways to start:
        </p>
      </div>

      <div className="space-y-4">
        {/* 1 — first project */}
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h3 className="text-white font-semibold mb-1">1 · Add your first project</h3>
          <p className="text-sm text-gray-400">
            Press <kbd className="px-1.5 py-0.5 rounded bg-gray-800 text-xs font-mono">Cmd+N</kbd> to
            quick-add, or bulk-import a directory of existing repos:
          </p>
          <CopyBlock text={`cd /path/to/marshal\nMARSHAL_URL=${window.location.origin} MARSHAL_TOKEN=<Settings → API Tokens> npm run scan`} />
        </section>

        {/* 2 — the board */}
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h3 className="text-white font-semibold mb-1">2 · Meet your Board of Directors</h3>
          <p className="text-sm text-gray-400">
            A multi-agent advisory council — no API key needed (<code className="text-xs bg-gray-800 px-1 rounded">--provider mock</code> is
            built in; it auto-upgrades to Ollama or Claude when available):
          </p>
          <CopyBlock text={`npx agent-marshal council "Should I ship this week or keep polishing?"`} />
        </section>

        {/* 3 — connect a machine */}
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h3 className="text-white font-semibold mb-1">3 · Connect a machine that builds for you</h3>
          <p className="text-sm text-gray-400 mb-1">
            The fleet agent runs your coding CLIs in tmux and reports back.
            {caps && (
              <span className="block mt-1 text-xs">
                This host:{' '}
                <span className={caps.tmux ? 'text-green-400' : 'text-yellow-400'}>tmux {caps.tmux ? '✓' : '✗'}</span>{' · '}
                <span className={agentCli ? 'text-green-400' : 'text-yellow-400'}>
                  {agentCli ? `${agentCli} ✓` : 'no agent CLI found'}
                </span>
                {caps.inContainer && (
                  <span className="block text-yellow-400 mt-1">
                    marshal is running in a container — terminals run on your real machines; connect one below.
                  </span>
                )}
              </span>
            )}
          </p>
          <CopyBlock text={`cd /path/to/marshal\nMARSHAL_URL=${window.location.origin} \\\nMARSHAL_TOKEN=<Settings → API Tokens> \\\nnpx tsx scripts/agent.ts`} />
          <p className="text-xs text-gray-500 mt-2">
            Full guide: <a className="text-indigo-400 hover:underline" href="https://github.com/gregstencel/marshal/blob/main/docs/FLEET.md" target="_blank" rel="noopener">docs/FLEET.md</a>
          </p>
        </section>

        {/* demo data */}
        <div className="text-center pt-2">
          <button
            onClick={loadDemoData}
            disabled={seeding}
            className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm transition-colors disabled:opacity-50"
          >
            {seeding ? 'Loading…' : 'Or load demo data to explore populated pages'}
          </button>
          {seedError && <p className="text-xs text-yellow-500 mt-2">{seedError}</p>}
        </div>
      </div>
    </div>
  );
}

// AI Operator prompt library (/prompt-library): prompts as VERSIONED ASSETS —
// version badges, history, diffs. The Developer-mode Command Centre remains
// the execution queue over the same data (dual-homed by design, docs/MODES.md
// D9 — different primary actions, same rows).

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAllCommandPrompts } from '../../hooks/useProjects';
import { PromptVersionHistory } from './PromptVersionHistory';

export function PromptLibrary() {
  const { data: prompts = [], isLoading } = useAllCommandPrompts();
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return (prompts as any[]).filter((p) => !q || p.title?.toLowerCase().includes(q) || p.project_name?.toLowerCase().includes(q));
  }, [prompts, query]);

  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex items-center gap-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search prompts…"
          className="flex-1 bg-gray-900 border border-gray-800 rounded-lg px-3 py-2 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-600"
        />
        <Link to="/command-centre" className="text-[11px] text-gray-500 hover:text-gray-200 transition-colors flex-shrink-0">
          Execution queue →
        </Link>
      </div>

      {isLoading ? (
        <p className="text-xs text-gray-500 animate-pulse">Loading prompts…</p>
      ) : filtered.length === 0 ? (
        <p className="text-[12px] text-gray-600 text-center py-8">No prompts{query ? ` matching “${query}”` : ' yet'}.</p>
      ) : (
        <ul className="space-y-1.5">
          {filtered.map((p: any) => (
            <li key={p.id} className="rounded-xl border border-gray-800 bg-gray-900/60 overflow-hidden">
              <button
                onClick={() => setOpenId(openId === p.id ? null : p.id)}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-gray-800/40 transition-colors"
              >
                <span className="flex-shrink-0">{p.project_icon || '📋'}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[13px] text-gray-200 truncate">{p.title}</span>
                  <span className="block text-[11px] text-gray-500 truncate">
                    {p.project_name}{p.agent_provider ? ` · ${p.agent_provider}` : ''} · {p.status}
                  </span>
                </span>
                <span
                  className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded flex-shrink-0"
                  style={{ background: 'var(--mode-accent-soft)', color: 'var(--mode-accent-text)' }}
                >
                  v{p.current_version || 1}
                </span>
              </button>
              {openId === p.id && (
                <div className="border-t border-gray-800 px-4 py-3">
                  <PromptVersionHistory promptId={p.id} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// The Inventor research library (/research) — a readable, searchable UI over
// the EXISTING knowledge layer (ai_memories / saved_pages / pastes). No new
// tables (docs/MODES.md D12). Absorbs Browser/MemoriesTab's role; the
// standalone Browser dashboard stays Admin-only.

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { MarkdownPreview } from '../Shared/MarkdownPreview';

type Tab = 'memories' | 'pages' | 'pastes';

const PROVIDER_ICONS: Record<string, string> = {
  claude: '🟠', chatgpt: '🟢', gemini: '🔵',
};

export function ResearchLibrary() {
  const [tab, setTab] = useState<Tab>('memories');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const { data: memories = [], isLoading: memLoading } = useQuery({
    queryKey: ['ai-memories', ''],
    queryFn: () => api.getAiMemories(),
  });
  const { data: pages = [], isLoading: pagesLoading } = useQuery({
    queryKey: ['saved-pages'],
    queryFn: () => api.getSavedPages(),
  });
  const { data: pastes = [], isLoading: pastesLoading } = useQuery({
    queryKey: ['pastes'],
    queryFn: () => api.getPastes(),
  });

  const q = query.toLowerCase();
  const match = (...fields: (string | null | undefined)[]) =>
    !q || fields.some((f) => (f || '').toLowerCase().includes(q));

  const filteredMemories = useMemo(
    () => (memories as any[]).filter((m) => match(m.title, m.summary, m.content?.slice(0, 2000))),
    [memories, q],
  );
  const filteredPages = useMemo(
    () => (pages as any[]).filter((p) => match(p.title, p.note, p.summary, p.url)),
    [pages, q],
  );
  const filteredPastes = useMemo(
    () => (pastes as any[]).filter((p) => match(p.key, p.content?.slice(0, 2000))),
    [pastes, q],
  );

  const counts: Record<Tab, number> = {
    memories: filteredMemories.length,
    pages: filteredPages.length,
    pastes: filteredPastes.length,
  };
  const loading = tab === 'memories' ? memLoading : tab === 'pages' ? pagesLoading : pastesLoading;

  const { data: openMemory } = useQuery({
    queryKey: ['ai-memory', openId],
    queryFn: () => api.getAiMemory(openId!),
    enabled: tab === 'memories' && !!openId,
  });

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="flex flex-wrap items-center gap-2">
        {(['memories', 'pages', 'pastes'] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => { setTab(t); setOpenId(null); }}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
              tab === t ? '' : 'border-gray-800 text-gray-400 hover:text-gray-200'
            }`}
            style={tab === t ? { background: 'var(--mode-accent-soft)', borderColor: 'var(--mode-accent-border)', color: 'var(--mode-accent-text)' } : undefined}
          >
            {t === 'memories' ? 'AI Memories' : t === 'pages' ? 'Saved Pages' : 'Pastes'}
            <span className="ml-1.5 text-[10px] text-gray-500">{counts[t]}</span>
          </button>
        ))}
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search the knowledge layer…"
          className="flex-1 min-w-[200px] bg-gray-900 border border-gray-800 rounded-lg px-3 py-1.5 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-600"
        />
      </div>

      {loading && <p className="text-xs text-gray-500 animate-pulse">Loading…</p>}

      {tab === 'memories' && !loading && (
        filteredMemories.length === 0 ? (
          <EmptyState what="AI memories" hint="Capture AI chats via the browser extension, or wait for the pastebin sync job." />
        ) : (
          <ul className="space-y-1.5">
            {filteredMemories.map((m) => (
              <li key={m.id} className="rounded-xl border border-gray-800 bg-gray-900/60 overflow-hidden">
                <button
                  onClick={() => setOpenId(openId === m.id ? null : m.id)}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-gray-800/40 transition-colors"
                >
                  <span className="flex-shrink-0">{PROVIDER_ICONS[m.provider] || '💬'}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] text-gray-200 truncate">{m.title || 'Untitled conversation'}</span>
                    {m.summary && <span className="block text-[11px] text-gray-500 truncate">{m.summary}</span>}
                  </span>
                  <span className="text-[10px] text-gray-600 flex-shrink-0">{(m.created_at || '').slice(0, 10)}</span>
                </button>
                {openId === m.id && (
                  <div className="border-t border-gray-800 px-4 py-3 max-h-[50vh] overflow-auto">
                    {openMemory ? <MarkdownPreview content={openMemory.content || ''} /> : <p className="text-xs text-gray-500 animate-pulse">Loading…</p>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )
      )}

      {tab === 'pages' && !pagesLoading && (
        filteredPages.length === 0 ? (
          <EmptyState what="saved pages" hint="Save pages to the pastebin reading list — they sync here." />
        ) : (
          <ul className="space-y-1.5">
            {filteredPages.map((p) => (
              <li key={p.id} className="rounded-xl border border-gray-800 bg-gray-900/60 px-3.5 py-2.5 flex items-center gap-2.5">
                {p.favicon ? <img src={p.favicon} className="w-4 h-4 rounded flex-shrink-0" /> : <span>🔗</span>}
                <span className="flex-1 min-w-0">
                  <a href={p.url} target="_blank" rel="noreferrer" className="block text-[13px] text-gray-200 truncate hover:underline">
                    {p.title || p.url}
                  </a>
                  <span className="block text-[11px] text-gray-500 truncate">{p.note || p.summary || p.url}</span>
                </span>
                {p.read ? <span className="text-[10px] text-green-500 flex-shrink-0">read</span> : <span className="text-[10px] text-amber-400 flex-shrink-0">unread</span>}
              </li>
            ))}
          </ul>
        )
      )}

      {tab === 'pastes' && !pastesLoading && (
        filteredPastes.length === 0 ? (
          <EmptyState what="pastes" hint="Pastes from your configured pastebin service sync here via the fleet job." />
        ) : (
          <ul className="space-y-1.5">
            {filteredPastes.map((p) => (
              <li key={p.id} className="rounded-xl border border-gray-800 bg-gray-900/60 overflow-hidden">
                <button
                  onClick={() => setOpenId(openId === p.id ? null : p.id)}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-gray-800/40 transition-colors"
                >
                  <span>📄</span>
                  <span className="flex-1 text-[13px] text-gray-200 truncate">{p.key}</span>
                  <span className="text-[10px] text-gray-600">{p.char_count ? `${Math.round(p.char_count / 1000)}k chars` : ''}</span>
                </button>
                {openId === p.id && (
                  <div className="border-t border-gray-800 px-4 py-3 max-h-[50vh] overflow-auto">
                    <PasteBody id={p.id} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}

function PasteBody({ id }: { id: string }) {
  const { data } = useQuery({ queryKey: ['paste', id], queryFn: () => api.getPaste(id) });
  if (!data) return <p className="text-xs text-gray-500 animate-pulse">Loading…</p>;
  return <MarkdownPreview content={data.content || ''} />;
}

function EmptyState({ what, hint }: { what: string; hint: string }) {
  return (
    <div className="text-center py-10 rounded-2xl border border-gray-800 bg-gray-900/50">
      <p className="text-2xl mb-2">📚</p>
      <p className="text-[13px] text-gray-400">No {what} yet.</p>
      <p className="text-[11px] text-gray-600 mt-1">{hint}</p>
    </div>
  );
}

import { useState } from 'react';
import {
  useAiMemories, useDeleteAiMemory, useGrabAiMemories, useUpdateAiMemory, useCreateAiMemory,
  useSavedPages, useUpdateSavedPage, useDeleteSavedPage, usePastes, useUpdatePaste,
} from '../../hooks/useProjects';
import { api } from '../../lib/api';

const PROVIDER_BADGE: Record<string, { label: string; cls: string }> = {
  claude: { label: 'Claude', cls: 'bg-purple-500/20 text-purple-300' },
  chatgpt: { label: 'ChatGPT', cls: 'bg-green-500/20 text-green-300' },
  gemini: { label: 'Gemini', cls: 'bg-blue-500/20 text-blue-300' },
  pastebin: { label: 'Note', cls: 'bg-amber-500/20 text-amber-300' },
  manual: { label: 'Manual', cls: 'bg-gray-600/40 text-gray-300' },
};

function timeAgo(ts?: string) {
  if (!ts) return '';
  const d = new Date(ts.replace(' ', 'T') + (ts.includes('Z') ? '' : 'Z'));
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

type Section = 'memories' | 'later' | 'pastes';

export function MemoriesTab() {
  const [section, setSection] = useState<Section>('memories');
  return (
    <div className="space-y-4">
      <div className="flex gap-1 text-sm">
        {([['memories', 'Memories'], ['later', 'Read Later'], ['pastes', 'Pastes']] as const).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setSection(k)}
            className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
              section === k ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-400 hover:text-gray-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {section === 'memories' && <MemoriesSection />}
      {section === 'later' && <ReadLaterSection />}
      {section === 'pastes' && <PastesSection />}
    </div>
  );
}

// ── Memories: AI chats + pastebin notes + manual, with summaries + manual create ──
function MemoriesSection() {
  const [search, setSearch] = useState('');
  const { data: memories = [], isLoading, refetch } = useAiMemories(search);
  const grab = useGrabAiMemories();
  const del = useDeleteAiMemory();
  const update = useUpdateAiMemory();
  const create = useCreateAiMemory();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [content, setContent] = useState<Record<string, string>>({});
  const [grabMsg, setGrabMsg] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');

  const startEdit = async (m: any) => {
    setExpanded(m.id);
    let body = content[m.id];
    if (body === undefined) {
      try { body = (await api.getAiMemory(m.id)).content || ''; } catch { body = ''; }
      setContent((c) => ({ ...c, [m.id]: body! }));
    }
    setEditTitle(m.title || '');
    setEditContent(body || '');
    setEditingId(m.id);
  };

  const saveEdit = async (id: string) => {
    await update.mutateAsync({ id, data: { title: editTitle, content: editContent } });
    setContent((c) => ({ ...c, [id]: editContent }));
    setEditingId(null);
  };

  const saveNew = async () => {
    if (!newContent.trim()) return;
    await create.mutateAsync({ title: newTitle || undefined, content: newContent });
    setNewTitle(''); setNewContent(''); setCreating(false);
  };

  const handleGrab = async () => {
    setGrabMsg(null);
    try {
      await grab.mutateAsync();
      setGrabMsg('Grabbing open AI tabs… memories will appear here in a few seconds (extension polls every ~30s).');
    } catch (e: any) {
      setGrabMsg(`Failed: ${e?.message || 'unknown error'}`);
    }
    setTimeout(() => setGrabMsg(null), 12000);
  };

  const toggle = async (id: string) => {
    if (expanded === id) { setExpanded(null); return; }
    setExpanded(id);
    if (!content[id]) {
      try { const full = await api.getAiMemory(id); setContent((c) => ({ ...c, [id]: full.content || '' })); }
      catch { setContent((c) => ({ ...c, [id]: '(failed to load)' })); }
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search memories by title or content…"
          className="flex-1 bg-gray-800 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button onClick={() => setCreating((v) => !v)} className="px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-sm transition-colors whitespace-nowrap" title="Write a memory manually">
          + New
        </button>
        <button onClick={handleGrab} disabled={grab.isPending} className="px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-60 text-white text-sm font-medium transition-colors whitespace-nowrap" title="Parse every open Claude/ChatGPT/Gemini tab and save it here">
          {grab.isPending ? 'Grabbing…' : 'Grab open AI chats'}
        </button>
        <button onClick={() => refetch()} className="px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm transition-colors">Refresh</button>
      </div>

      {creating && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-3 space-y-2">
          <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Title (optional)" className="w-full bg-gray-800 rounded px-2.5 py-1.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-indigo-500" />
          <textarea value={newContent} onChange={(e) => setNewContent(e.target.value)} rows={6} placeholder="Write anything you want the board to remember…" className="w-full bg-gray-800 rounded px-2.5 py-2 text-[12px] text-gray-200 font-mono leading-relaxed focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-y" />
          <div className="flex items-center gap-2">
            <button onClick={saveNew} disabled={create.isPending || !newContent.trim()} className="px-3 py-1 rounded text-xs font-medium bg-green-600 hover:bg-green-500 disabled:opacity-60 text-white">{create.isPending ? 'Saving…' : 'Save memory'}</button>
            <button onClick={() => setCreating(false)} className="px-3 py-1 rounded text-xs text-gray-400 hover:text-gray-200">Cancel</button>
          </div>
        </div>
      )}

      {grabMsg && <div className="text-sm text-purple-300 bg-purple-500/10 border border-purple-500/30 rounded-lg px-3.5 py-2">{grabMsg}</div>}

      {isLoading ? (
        <div className="text-gray-500 text-sm py-8 text-center">Loading…</div>
      ) : memories.length === 0 ? (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-6 text-center text-gray-400 text-sm">
          No memories yet. Open some Claude / ChatGPT / Gemini conversations then click
          <span className="text-purple-300"> Grab open AI chats</span>, or add one with <span className="text-gray-200">+ New</span>.
        </div>
      ) : (
        <div className="space-y-2">
          {memories.map((m: any) => {
            const badge = PROVIDER_BADGE[m.provider] || { label: m.provider, cls: 'bg-gray-700 text-gray-300' };
            const isOpen = expanded === m.id;
            const meta = m.provider === 'pastebin' || m.provider === 'manual'
              ? timeAgo(m.updated_at)
              : `${m.turn_count} turns · ${timeAgo(m.updated_at)}`;
            return (
              <div key={m.id} className="bg-gray-900 border border-gray-800 rounded-lg overflow-hidden">
                <div className="px-4 py-3 flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <button onClick={() => toggle(m.id)} className="text-left w-full">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${badge.cls}`}>{badge.label}</span>
                        <span className="text-[11px] text-gray-500">{meta}</span>
                      </div>
                      <p className="text-sm font-medium text-gray-100 truncate">{m.title || '(untitled)'}</p>
                      {m.summary ? (
                        <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-2 italic">{m.summary}</p>
                      ) : !isOpen && m.preview ? (
                        <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{m.preview.replace(/^##\s*(You|Assistant)\s*/i, '')}</p>
                      ) : null}
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button onClick={() => startEdit(m)} className="px-2 py-1 rounded text-[11px] font-medium bg-gray-700 hover:bg-gray-600 text-gray-200" title="Edit this memory">Edit</button>
                    {m.url && (
                      <a href={m.url} target="_blank" rel="noreferrer" className="px-2 py-1 rounded text-[11px] font-medium bg-indigo-600/80 hover:bg-indigo-500 text-white" title="Open source">Open</a>
                    )}
                    <button onClick={() => del.mutate(m.id)} className="px-2 py-1 rounded text-[11px] text-gray-500 hover:text-red-400 hover:bg-red-500/10" title="Delete memory">✕</button>
                  </div>
                </div>
                {isOpen && editingId === m.id ? (
                  <div className="border-t border-gray-800 px-4 py-3 space-y-2">
                    <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} placeholder="Title" className="w-full bg-gray-800 rounded px-2.5 py-1.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-indigo-500" />
                    <textarea value={editContent} onChange={(e) => setEditContent(e.target.value)} rows={16} className="w-full bg-gray-800 rounded px-2.5 py-2 text-[12px] text-gray-200 font-mono leading-relaxed focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-y" />
                    <div className="flex items-center gap-2">
                      <button onClick={() => saveEdit(m.id)} disabled={update.isPending} className="px-3 py-1 rounded text-xs font-medium bg-green-600 hover:bg-green-500 disabled:opacity-60 text-white">{update.isPending ? 'Saving…' : 'Save'}</button>
                      <button onClick={() => setEditingId(null)} className="px-3 py-1 rounded text-xs text-gray-400 hover:text-gray-200">Cancel</button>
                    </div>
                  </div>
                ) : isOpen ? (
                  <div className="border-t border-gray-800 px-4 py-3 max-h-96 overflow-y-auto">
                    <pre className="text-[12px] text-gray-300 whitespace-pre-wrap font-sans leading-relaxed">{content[m.id] ?? 'Loading…'}</pre>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Read Later: saved pages from pastebin _later ──
function ReadLaterSection() {
  const [filter, setFilter] = useState<'0' | '1' | undefined>('0');
  const { data: pages = [], isLoading } = useSavedPages(filter);
  const update = useUpdateSavedPage();
  const del = useDeleteSavedPage();

  return (
    <div className="space-y-3">
      <div className="flex gap-1 text-xs">
        {([['0', 'Unread'], ['1', 'Read'], [undefined, 'All']] as const).map(([k, label]) => (
          <button key={label} onClick={() => setFilter(k)} className={`px-2.5 py-1 rounded ${filter === k ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-400 hover:text-gray-200'}`}>{label}</button>
        ))}
      </div>
      {isLoading ? (
        <div className="text-gray-500 text-sm py-8 text-center">Loading…</div>
      ) : pages.length === 0 ? (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-6 text-center text-gray-400 text-sm">No saved pages. Use the extension's “save page for later” (Alt+Shift+T); they sync here daily.</div>
      ) : (
        <div className="space-y-2">
          {pages.map((p: any) => (
            <div key={p.id} className="bg-gray-900 border border-gray-800 rounded-lg px-4 py-3 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <a href={p.url} target="_blank" rel="noreferrer" className="text-sm font-medium text-gray-100 hover:text-indigo-300 truncate block">{p.title || p.url}</a>
                <p className="text-[11px] text-gray-600 truncate">{p.url}</p>
                {p.summary && <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-2 italic">{p.summary}</p>}
                {p.note && <p className="text-[11px] text-amber-300/80 mt-0.5">📝 {p.note}</p>}
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button onClick={() => update.mutate({ id: p.id, data: { read: !p.read } })} className={`px-2 py-1 rounded text-[11px] font-medium ${p.read ? 'bg-gray-700 text-gray-300' : 'bg-green-600/80 hover:bg-green-500 text-white'}`} title="Toggle read">
                  {p.read ? 'Read' : 'Mark read'}
                </button>
                <button onClick={() => del.mutate(p.id)} className="px-2 py-1 rounded text-[11px] text-gray-500 hover:text-red-400 hover:bg-red-500/10" title="Delete">✕</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Pastes: pastebin key/value store ──
function PastesSection() {
  const { data: pastes = [], isLoading } = usePastes();
  const update = useUpdatePaste();
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const open = async (p: any) => {
    if (openId === p.id) { setOpenId(null); return; }
    const full = await api.getPaste(p.id);
    setDraft(full?.content || '');
    setOpenId(p.id);
  };

  return (
    <div className="space-y-2">
      {isLoading ? (
        <div className="text-gray-500 text-sm py-8 text-center">Loading…</div>
      ) : pastes.length === 0 ? (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-6 text-center text-gray-400 text-sm">No pastes. Pastes from your configured pastebin service sync here daily.</div>
      ) : (
        pastes.map((p: any) => (
          <div key={p.id} className="bg-gray-900 border border-gray-800 rounded-lg overflow-hidden">
            <button onClick={() => open(p)} className="w-full px-4 py-3 flex items-center gap-3 text-left">
              <span className="text-sm font-mono text-gray-100 flex-1 truncate">{p.key}</span>
              <span className="text-[11px] text-gray-500">{p.char_count} chars · {timeAgo(p.updated_at)}</span>
            </button>
            {openId === p.id && (
              <div className="border-t border-gray-800 px-4 py-3 space-y-2">
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={12} className="w-full bg-gray-800 rounded px-2.5 py-2 text-[12px] text-gray-200 font-mono leading-relaxed focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-y" />
                <button onClick={() => update.mutate({ id: p.id, content: draft })} disabled={update.isPending} className="px-3 py-1 rounded text-xs font-medium bg-green-600 hover:bg-green-500 disabled:opacity-60 text-white">{update.isPending ? 'Saving…' : 'Save (writes back to pastebin)'}</button>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

import { useState, useEffect, useMemo } from 'react';
import { useInbox, useProcessInbox, useDashboard, useTranscribeInbox, useFocusAreas, useSetTaskFocusArea, useCaptureInbox } from '../../hooks/useProjects';
import { api } from '../../lib/api';
import { useQueryClient } from '@tanstack/react-query';

type FilterType = 'all' | 'text' | 'voice';
type SortType = 'newest' | 'oldest';

export function InboxProcessor() {
  const { data: items = [], isLoading } = useInbox();
  const processInbox = useProcessInbox();
  const captureInbox = useCaptureInbox();
  const { data: dashboard } = useDashboard();
  const { data: focusAreas = [] } = useFocusAreas();
  const setTaskFocusArea = useSetTaskFocusArea();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<FilterType>('all');
  const [sort, setSort] = useState<SortType>('newest');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [defaultProjectId, setDefaultProjectId] = useState('');
  const [quickText, setQuickText] = useState('');

  const allProjects = dashboard?.projects || [];
  // Exclude the system Inbox project from the destination list (you can't move from Inbox to Inbox).
  const projects = allProjects.filter((p: any) => p.slug !== 'inbox');

  // Set default project on first load
  useEffect(() => {
    if (!defaultProjectId && projects.length > 0) {
      setDefaultProjectId(projects[0].id);
    }
  }, [defaultProjectId, projects]);

  const filtered = useMemo(() => {
    let result = [...items];

    // Search
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((item: any) =>
        (item.content || '').toLowerCase().includes(q) ||
        (item.transcription || '').toLowerCase().includes(q)
      );
    }

    // Filter by type
    if (filterType === 'text') result = result.filter((i: any) => i.content_type !== 'voice');
    if (filterType === 'voice') result = result.filter((i: any) => i.content_type === 'voice');

    // Sort
    result.sort((a: any, b: any) => {
      const da = new Date(a.created_at).getTime();
      const db = new Date(b.created_at).getTime();
      return sort === 'newest' ? db - da : da - db;
    });

    return result;
  }, [items, search, filterType, sort]);

  const voiceCount = items.filter((i: any) => i.content_type === 'voice').length;
  const textCount = items.length - voiceCount;

  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function selectAll() {
    setSelectedIds(new Set(filtered.map((i: any) => i.id)));
  }

  async function bulkDiscard() {
    if (selectedIds.size === 0) return;
    if (!confirm(`Discard ${selectedIds.size} item(s)?`)) return;
    for (const id of selectedIds) {
      await processInbox.mutateAsync({ id, action: 'discard' });
    }
    setSelectedIds(new Set());
  }

  async function bulkMakeTask() {
    if (selectedIds.size === 0 || !defaultProjectId) return;
    const targetProject = projects.find((p: any) => p.id === defaultProjectId);
    if (!confirm(`Move ${selectedIds.size} item(s) to ${targetProject?.icon || ''} ${targetProject?.name || 'selected project'}?`)) return;
    for (const id of selectedIds) {
      const item = items.find((i: any) => i.id === id);
      const title = item?.transcription || item?.content || 'Inbox item';
      await processInbox.mutateAsync({ id, action: 'task', project_id: defaultProjectId, title: title.substring(0, 200) });
    }
    setSelectedIds(new Set());
  }

  async function handleQuickCapture(e: React.FormEvent) {
    e.preventDefault();
    const text = quickText.trim();
    if (!text) return;
    setQuickText('');
    await captureInbox.mutateAsync({ content: text });
  }

  if (isLoading) {
    return <div className="flex items-center justify-center h-64 text-gray-500">Loading...</div>;
  }

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      {/* Header */}
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-white">&#128235; Inbox</h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
          {items.length} item{items.length !== 1 ? 's' : ''}
          {voiceCount > 0 && <> &middot; {voiceCount} voice</>}
          {textCount > 0 && <> &middot; {textCount} text</>}
        </p>
      </div>

      {/* Quick capture — always creates a task in the Inbox project */}
      <form onSubmit={handleQuickCapture} className="flex items-center gap-2">
        <input
          value={quickText}
          onChange={e => setQuickText(e.target.value)}
          placeholder="Capture anything &mdash; press Enter"
          className="flex-1 bg-gray-800 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 border border-gray-700"
        />
        <button
          type="submit"
          disabled={captureInbox.isPending || !quickText.trim()}
          className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap"
        >
          {captureInbox.isPending ? 'Saving...' : '+ Add'}
        </button>
      </form>

      {/* Search + Filters */}
      {items.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative sm:flex-1 sm:min-w-[200px]">
            <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search inbox..."
              className="w-full bg-gray-800 rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 border border-gray-700"
            />
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-gray-700 overflow-hidden flex-1 sm:flex-none">
              {(['all', 'text', 'voice'] as FilterType[]).map(f => (
                <button
                  key={f}
                  onClick={() => setFilterType(f)}
                  className={`flex-1 sm:flex-none px-3 py-2 sm:py-1.5 text-xs font-medium transition-colors ${
                    filterType === f ? 'bg-gray-700 text-white' : 'bg-gray-800 text-gray-400 hover:text-gray-200'
                  }`}
                >
                  {f === 'all' ? 'All' : f === 'text' ? 'Text' : 'Voice'}
                </button>
              ))}
            </div>
            <button
              onClick={() => setSort(sort === 'newest' ? 'oldest' : 'newest')}
              className="px-3 py-2 sm:py-1.5 rounded-lg text-xs text-gray-400 hover:text-white bg-gray-800 border border-gray-700 transition-colors whitespace-nowrap"
            >
              {sort === 'newest' ? 'Newest' : 'Oldest'}
            </button>
          </div>
        </div>
      )}

      {/* Bulk actions — destination project is chosen here, contextually */}
      {selectedIds.size > 0 && (
        <div className="flex items-center gap-2 flex-wrap bg-gray-900 border border-gray-800 rounded-lg px-3 sm:px-4 py-2">
          <span className="text-xs text-gray-400">{selectedIds.size} selected</span>
          <button onClick={selectAll} className="text-xs text-gray-500 hover:text-white transition-colors">All ({filtered.length})</button>
          <button onClick={() => setSelectedIds(new Set())} className="text-xs text-gray-500 hover:text-white transition-colors">Clear</button>
          <div className="flex-1" />
          {projects.length > 0 && (
            <select
              value={defaultProjectId}
              onChange={e => setDefaultProjectId(e.target.value)}
              className="bg-gray-800 text-xs text-gray-300 rounded-lg px-2 py-1 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500 max-w-[180px]"
              title="Destination project"
            >
              {projects.map((p: any) => (
                <option key={p.id} value={p.id}>{p.icon} {p.name}</option>
              ))}
            </select>
          )}
          <button
            onClick={bulkMakeTask}
            disabled={processInbox.isPending || !defaultProjectId}
            className="px-2.5 py-1.5 sm:py-1 rounded text-xs bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-50"
          >
            Move &rarr; ({selectedIds.size})
          </button>
          <button
            onClick={bulkDiscard}
            disabled={processInbox.isPending}
            className="px-2.5 py-1.5 sm:py-1 rounded text-xs text-gray-400 hover:text-amber-400 transition-colors disabled:opacity-50"
          >
            Discard
          </button>
        </div>
      )}

      {/* Empty state */}
      {items.length === 0 ? (
        <div className="bg-gray-900/50 border border-gray-800 rounded-lg p-8 text-center">
          <div className="text-4xl mb-3">&#128235;</div>
          <p className="text-gray-400">Inbox zero!</p>
          <p className="text-sm text-gray-500 mt-1">Capture ideas with Cmd+N &rarr; Quick Capture (text or voice)</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-8 text-gray-600 text-sm">No items match your search.</div>
      ) : (
        <div className="space-y-2">
          {filtered.map((item: any) => (
            <InboxCard
              key={item.id}
              item={item}
              projects={projects}
              defaultProjectId={defaultProjectId}
              focusAreas={focusAreas}
              onProcess={processInbox.mutateAsync}
              onSetFocusArea={(taskId: string, areaId: string | null) => setTaskFocusArea.mutateAsync({ taskId, focusAreaId: areaId })}
              isPending={processInbox.isPending}
              selected={selectedIds.has(item.id)}
              onToggleSelect={() => toggleSelect(item.id)}
              expanded={expandedId === item.id}
              onToggleExpand={() => setExpandedId(expandedId === item.id ? null : item.id)}
              onDelete={async () => {
                await api.deleteInbox(item.id);
                qc.invalidateQueries({ queryKey: ['inbox'] });
                qc.invalidateQueries({ queryKey: ['inbox-count'] });
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function InboxCard({ item, projects, defaultProjectId, focusAreas, onProcess, onSetFocusArea, isPending, selected, onToggleSelect, expanded, onToggleExpand, onDelete }: {
  item: any;
  projects: any[];
  defaultProjectId: string;
  focusAreas: any[];
  onProcess: (data: any) => Promise<any>;
  onSetFocusArea: (taskId: string, areaId: string | null) => Promise<any>;
  isPending: boolean;
  selected: boolean;
  onToggleSelect: () => void;
  expanded: boolean;
  onToggleExpand: () => void;
  onDelete: () => Promise<any>;
}) {
  const transcribe = useTranscribeInbox();
  const [action, setAction] = useState<'task' | 'note' | null>(null);
  const [projectId, setProjectId] = useState(defaultProjectId);
  const [title, setTitle] = useState(item.transcription || item.content || '');
  const [focusAreaId, setFocusAreaId] = useState<string>('');

  const isVoice = item.content_type === 'voice';
  const hasTranscription = !!item.transcription;
  const displayContent = item.transcription || item.content || '';
  const isLong = displayContent.length > 120;
  const preview = isLong ? displayContent.substring(0, 120) + '...' : displayContent;

  async function handleProcess(processAction: 'task' | 'note' | 'discard') {
    try {
      const result = await onProcess({
        id: item.id,
        action: processAction,
        project_id: processAction !== 'discard' ? (projectId || defaultProjectId) : undefined,
        title: processAction === 'task' ? title.substring(0, 200) : undefined,
      });
      // Assign focus area to the newly created task
      if (processAction === 'task' && focusAreaId && result?.processed_to_id) {
        try { await onSetFocusArea(result.processed_to_id, focusAreaId); } catch {}
      }
      setAction(null);
      setFocusAreaId('');
    } catch (err: any) {
      alert(err.message);
    }
  }

  async function handleTranscribe() {
    try {
      const result = await transcribe.mutateAsync(item.id);
      if (result.transcription) setTitle(result.transcription);
    } catch (err: any) {
      alert(err.message);
    }
  }

  function timeAgo(dateStr: string): string {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'now';
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h`;
    const days = Math.floor(hours / 24);
    return `${days}d`;
  }

  return (
    <div className={`bg-gray-900 border rounded-lg overflow-hidden transition-colors ${
      selected ? 'border-indigo-500/50' : 'border-gray-800 hover:border-gray-700'
    }`}>
      <div className="flex items-start gap-2 sm:gap-3 px-3 sm:px-4 py-3">
        {/* Selection checkbox */}
        <button
          onClick={(e) => { e.stopPropagation(); onToggleSelect(); }}
          className={`w-5 h-5 sm:w-4 sm:h-4 rounded border-2 flex-shrink-0 mt-0.5 flex items-center justify-center transition-colors ${
            selected ? 'bg-indigo-600 border-indigo-600' : 'border-gray-600 hover:border-indigo-500'
          }`}
        >
          {selected && (
            <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          )}
        </button>

        {/* Content */}
        <div className="flex-1 min-w-0 cursor-pointer" onClick={onToggleExpand}>
          <div className="flex items-center gap-2 mb-1">
            {isVoice && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300">voice</span>
            )}
            {isVoice && !hasTranscription && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400">needs transcription</span>
            )}
            {item.due_date && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300">{item.due_date}</span>
            )}
            <span className="text-[10px] text-gray-600 ml-auto">{timeAgo(item.created_at)}</span>
          </div>
          <p className="text-sm text-gray-300">
            {expanded || !isLong ? displayContent : preview}
          </p>
          {isLong && !expanded && (
            <button className="text-[10px] text-gray-500 mt-1 hover:text-gray-300">show more</button>
          )}
        </div>

        {/* Quick actions */}
        <div className="flex items-center gap-0.5 sm:gap-1 flex-shrink-0">
          {isVoice && !hasTranscription ? (
            <button
              onClick={handleTranscribe}
              disabled={transcribe.isPending}
              className="p-2 sm:px-2 sm:py-1 rounded text-xs text-violet-400 hover:bg-violet-500/10 transition-colors disabled:opacity-50"
              title="Transcribe"
            >
              {transcribe.isPending ? (
                <span className="animate-spin inline-block w-4 h-4 sm:w-3 sm:h-3 border border-violet-400/30 border-t-violet-400 rounded-full" />
              ) : (
                <svg className="w-5 h-5 sm:w-4 sm:h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                </svg>
              )}
            </button>
          ) : (
            <>
              <button
                onClick={(e) => { e.stopPropagation(); setAction('task'); if (!expanded) onToggleExpand(); }}
                className="p-2 sm:px-2 sm:py-1 rounded text-xs text-indigo-400 hover:bg-indigo-500/10 transition-colors"
                title="Make task"
              >
                <svg className="w-5 h-5 sm:w-4 sm:h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); setAction('note'); if (!expanded) onToggleExpand(); }}
                className="p-2 sm:px-2 sm:py-1 rounded text-xs text-gray-400 hover:bg-gray-700 transition-colors"
                title="Save as note"
              >
                <svg className="w-5 h-5 sm:w-4 sm:h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                </svg>
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); handleProcess('discard'); }}
                disabled={isPending}
                className="p-2 sm:px-2 sm:py-1 rounded text-xs text-gray-500 hover:text-amber-400 transition-colors disabled:opacity-50"
                title="Discard"
              >
                <svg className="w-5 h-5 sm:w-4 sm:h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </button>
            </>
          )}
          <button
            onClick={async (e) => {
              e.stopPropagation();
              if (!confirm('Delete permanently?')) return;
              await onDelete();
            }}
            className="p-2 sm:px-2 sm:py-1 rounded text-xs text-gray-600 hover:text-red-400 transition-colors"
            title="Delete permanently"
          >
            <svg className="w-5 h-5 sm:w-4 sm:h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Audio player (voice items, expanded or always) */}
      {isVoice && expanded && (
        <div className="px-4 pb-2">
          <audio controls preload="none" src={`/api/inbox/${item.id}/audio`} className="w-full h-8" />
        </div>
      )}

      {/* Expanded processing form */}
      {expanded && action && (
        <div className="px-4 pb-3 pt-1 border-t border-gray-800/50 space-y-2">
          <select
            value={projectId}
            onChange={e => setProjectId(e.target.value)}
            className="w-full bg-gray-800 rounded-lg px-3 py-1.5 text-xs text-gray-300 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            {projects.map((p: any) => (
              <option key={p.id} value={p.id}>{p.icon} {p.name}</option>
            ))}
          </select>

          {action === 'task' && (
            <>
            <input
              value={title}
              onChange={e => setTitle(e.target.value)}
              className="w-full bg-gray-800 rounded-lg px-3 py-1.5 text-xs text-white border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              placeholder="Task title"
              onKeyDown={e => { if (e.key === 'Enter') handleProcess('task'); }}
              autoFocus
            />
            {focusAreas.length > 0 && (
              <select
                value={focusAreaId}
                onChange={e => setFocusAreaId(e.target.value)}
                className="w-full bg-gray-800 rounded-lg px-3 py-1.5 text-xs text-gray-300 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="">No focus area</option>
                {focusAreas.map((a: any) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            )}
            </>
          )}

          <div className="flex gap-2">
            <button
              onClick={() => handleProcess(action)}
              disabled={isPending}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors disabled:opacity-50"
            >
              {isPending ? 'Processing...' : action === 'task' ? 'Create Task' : 'Save Note'}
            </button>
            <button onClick={() => setAction(null)} className="px-3 py-1.5 rounded-lg text-gray-400 hover:text-white text-xs">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import { useState, useMemo } from 'react';
import {
  usePersonalFacts,
  useCreatePersonalFact,
  useCreatePersonalFactsBulk,
  useUpdatePersonalFact,
  useDeletePersonalFact,
  useParsePersonalFacts,
  useImportPersonalFactsFromProfile,
  type PersonalFact,
} from '../../hooks/useMe';

const CATEGORIES: { key: string; label: string; hint: string }[] = [
  { key: 'strength', label: 'Strengths', hint: 'What you\'re naturally good at' },
  { key: 'flow_work', label: 'Flow Work', hint: 'Work that puts you in flow' },
  { key: 'avoidance', label: 'Avoidance', hint: 'What you avoid or procrastinate on' },
  { key: 'vision', label: 'Vision', hint: 'Goals, aspirations, direction' },
  { key: 'sabotage', label: 'Self-Sabotage', hint: 'Recurring patterns that hurt you' },
  { key: 'limiting_belief', label: 'Limiting Beliefs', hint: 'Beliefs that hold you back' },
  { key: 'value', label: 'Values', hint: 'What you care about deeply' },
  { key: 'skill', label: 'Skills', hint: 'Concrete abilities, tools, technologies' },
  { key: 'preference', label: 'Preferences', hint: 'Working / lifestyle preferences' },
  { key: 'context', label: 'Context', hint: 'Biographical facts: role, history, relationships' },
  { key: 'custom', label: 'Other', hint: 'Anything else worth remembering' },
];

const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  CATEGORIES.map(c => [c.key, c.label])
);

const SOURCE_LABELS: Record<string, string> = {
  manual: 'Manual',
  paste_parsed: 'AI-parsed paste',
  profile_setup: 'Profile setup',
  seed_initial: 'Initial seed',
  seed_user_paste: 'User paste seed',
  imported: 'Imported',
};

export function PersonalProfile() {
  const { data: facts = [], isLoading } = usePersonalFacts();
  const createFact = useCreatePersonalFact();
  const updateFact = useUpdatePersonalFact();
  const deleteFact = useDeletePersonalFact();
  const createBulk = useCreatePersonalFactsBulk();
  const parseFacts = useParsePersonalFacts();
  const importProfile = useImportPersonalFactsFromProfile();

  const [pasteText, setPasteText] = useState('');
  const [reviewFacts, setReviewFacts] = useState<{ category: string; content: string; selected: boolean }[] | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<string>('all');

  const allFacts = facts as PersonalFact[];

  const sources = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const f of allFacts) {
      counts[f.source] = (counts[f.source] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [allFacts]);

  const visibleFacts = useMemo(() => {
    return sourceFilter === 'all'
      ? allFacts
      : allFacts.filter(f => f.source === sourceFilter);
  }, [allFacts, sourceFilter]);

  const grouped = useMemo(() => {
    const out: Record<string, PersonalFact[]> = {};
    for (const f of visibleFacts) {
      if (!out[f.category]) out[f.category] = [];
      out[f.category].push(f);
    }
    return out;
  }, [visibleFacts]);

  async function handleParse() {
    if (!pasteText.trim()) return;
    setParseError(null);
    try {
      const res = await parseFacts.mutateAsync(pasteText);
      if (res.facts.length === 0) {
        setParseError('No facts extracted. Try adding more detail or context.');
        return;
      }
      setReviewFacts(res.facts.map(f => ({ ...f, selected: true })));
    } catch (err: any) {
      setParseError(err.message || 'Parse failed');
    }
  }

  async function handleImportProfile() {
    setParseError(null);
    try {
      const res = await importProfile.mutateAsync();
      if (res.facts.length === 0) {
        setParseError('Nothing to import — your user_profile is empty.');
        return;
      }
      setReviewFacts(res.facts.map(f => ({ ...f, selected: true })));
    } catch (err: any) {
      setParseError(err.message || 'Import failed');
    }
  }

  async function handleSaveReview() {
    if (!reviewFacts) return;
    const toSave = reviewFacts
      .filter(f => f.selected && f.content.trim())
      .map(f => ({ category: f.category, content: f.content.trim(), source: 'paste_parsed' }));
    if (toSave.length === 0) {
      setReviewFacts(null);
      return;
    }
    await createBulk.mutateAsync(toSave);
    setReviewFacts(null);
    setPasteText('');
  }

  if (isLoading) {
    return <div className="flex items-center justify-center h-64 text-gray-500">Loading...</div>;
  }

  const totalFacts = allFacts.length;
  const visibleCount = visibleFacts.length;

  async function handleDeleteSource(source: string) {
    const sourceLabel = SOURCE_LABELS[source] || source;
    const sourceFacts = allFacts.filter(f => f.source === source);
    if (!confirm(`Delete all ${sourceFacts.length} facts from "${sourceLabel}"? This cannot be undone.`)) return;
    for (const f of sourceFacts) {
      await deleteFact.mutateAsync(f.id);
    }
    setSourceFilter('all');
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-white">Personal Profile</h1>
          <p className="text-sm text-gray-500 mt-1">
            Atomic facts about you. Used to personalize the AI coach.{' '}
            {sourceFilter === 'all'
              ? `${totalFacts} fact${totalFacts === 1 ? '' : 's'} stored.`
              : `Showing ${visibleCount} of ${totalFacts} (filtered).`}
          </p>
        </div>

        {sources.length > 1 && (
          <div className="flex items-center gap-2 shrink-0">
            <label className="text-xs text-gray-500">Filter by source:</label>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="bg-gray-800 border border-gray-700 rounded-md px-2 py-1.5 text-xs text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All sources ({totalFacts})</option>
              {sources.map(([src, count]) => (
                <option key={src} value={src}>{SOURCE_LABELS[src] || src} ({count})</option>
              ))}
            </select>
            {sourceFilter !== 'all' && (
              <button
                onClick={() => handleDeleteSource(sourceFilter)}
                className="text-xs text-red-400/70 hover:text-red-400 transition-colors px-2 py-1.5 rounded-md border border-red-500/20 hover:border-red-500/40"
                title="Delete all facts with this source"
              >
                Delete all
              </button>
            )}
          </div>
        )}
      </div>

      {/* Paste & parse */}
      <section className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Paste raw text about yourself</h2>
          <p className="text-sm text-gray-500 mt-1">
            Bio, journal entry, personality test result, old notes — paste whatever. Anthropic will extract atomic facts.
            You'll review before anything is saved.
          </p>
        </div>
        <textarea
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          placeholder="Paste anything: a bio, a journal entry, an Enneagram description, notes from therapy..."
          className="w-full bg-gray-800 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y text-sm"
          rows={6}
        />
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleParse}
            disabled={!pasteText.trim() || parseFacts.isPending}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            {parseFacts.isPending ? 'Parsing...' : 'Parse & Review'}
          </button>
          <button
            onClick={handleImportProfile}
            disabled={importProfile.isPending}
            className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm transition-colors disabled:opacity-50"
            title="Run Anthropic over your existing user_profile blobs and split them into atomic facts"
          >
            {importProfile.isPending ? 'Importing...' : 'Import from old profile'}
          </button>
          {parseError && (
            <span className="text-xs text-red-400">{parseError}</span>
          )}
        </div>
      </section>

      {/* Facts grouped by category */}
      <section className="space-y-6">
        {CATEGORIES.map(cat => (
          <CategorySection
            key={cat.key}
            category={cat.key}
            label={cat.label}
            hint={cat.hint}
            facts={grouped[cat.key] || []}
            onCreate={(content) => createFact.mutate({ category: cat.key, content, source: 'manual' })}
            onUpdate={(id, data) => updateFact.mutate({ id, data })}
            onDelete={(id) => deleteFact.mutate(id)}
          />
        ))}
      </section>

      {/* Review modal */}
      {reviewFacts && (
        <ReviewModal
          facts={reviewFacts}
          onChange={setReviewFacts}
          onSave={handleSaveReview}
          onCancel={() => setReviewFacts(null)}
          isSaving={createBulk.isPending}
        />
      )}
    </div>
  );
}

function CategorySection({
  category, label, hint, facts, onCreate, onUpdate, onDelete,
}: {
  category: string;
  label: string;
  hint: string;
  facts: PersonalFact[];
  onCreate: (content: string) => void;
  onUpdate: (id: string, data: { category?: string; content?: string; pinned?: boolean }) => void;
  onDelete: (id: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [newContent, setNewContent] = useState('');

  function handleAdd() {
    if (!newContent.trim()) return;
    onCreate(newContent.trim());
    setNewContent('');
    setAdding(false);
  }

  return (
    <div className="bg-gray-900 rounded-xl border border-gray-800 p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-white">{label}</h3>
          <p className="text-xs text-gray-500 mt-0.5">{hint}</p>
        </div>
        <span className="text-xs text-gray-600 shrink-0">{facts.length}</span>
      </div>

      {facts.length > 0 && (
        <div className="space-y-2">
          {facts.map(f => (
            <FactRow key={f.id} fact={f} onUpdate={onUpdate} onDelete={onDelete} />
          ))}
        </div>
      )}

      {adding ? (
        <div className="flex gap-2 items-start">
          <textarea
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder={`Add a ${label.toLowerCase()} fact...`}
            className="flex-1 bg-gray-800 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
            rows={2}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleAdd();
              if (e.key === 'Escape') { setAdding(false); setNewContent(''); }
            }}
          />
          <div className="flex flex-col gap-1">
            <button
              onClick={handleAdd}
              disabled={!newContent.trim()}
              className="px-3 py-1.5 rounded-md text-xs bg-indigo-600 hover:bg-indigo-500 text-white font-medium disabled:opacity-50"
            >
              Add
            </button>
            <button
              onClick={() => { setAdding(false); setNewContent(''); }}
              className="px-3 py-1.5 rounded-md text-xs text-gray-400 hover:text-white"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setAdding(true)}
          className="w-full py-2 rounded-lg border border-dashed border-gray-700 text-xs text-gray-500 hover:text-gray-300 hover:border-gray-600 transition-colors"
        >
          + Add fact
        </button>
      )}
    </div>
  );
}

function FactRow({
  fact, onUpdate, onDelete,
}: {
  fact: PersonalFact;
  onUpdate: (id: string, data: { category?: string; content?: string; pinned?: boolean }) => void;
  onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(fact.content);
  const [draftCategory, setDraftCategory] = useState(fact.category);

  function handleSave() {
    if (!draft.trim()) return;
    onUpdate(fact.id, {
      content: draft.trim(),
      category: draftCategory !== fact.category ? draftCategory : undefined,
    });
    setEditing(false);
  }

  if (editing) {
    return (
      <div className="bg-gray-800 rounded-lg p-2.5 space-y-2">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="w-full bg-gray-950 rounded-md px-2.5 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
          rows={2}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSave();
            if (e.key === 'Escape') { setEditing(false); setDraft(fact.content); setDraftCategory(fact.category); }
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <select
            value={draftCategory}
            onChange={(e) => setDraftCategory(e.target.value)}
            className="bg-gray-950 rounded-md px-2 py-1 text-xs text-gray-300 border border-gray-700"
          >
            {CATEGORIES.map(c => (
              <option key={c.key} value={c.key}>{c.label}</option>
            ))}
          </select>
          <div className="flex gap-1">
            <button
              onClick={handleSave}
              className="px-2.5 py-1 rounded-md text-xs bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              Save
            </button>
            <button
              onClick={() => { setEditing(false); setDraft(fact.content); setDraftCategory(fact.category); }}
              className="px-2.5 py-1 rounded-md text-xs text-gray-400 hover:text-white"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex items-start gap-2 bg-gray-800/50 hover:bg-gray-800 rounded-lg px-3 py-2 transition-colors">
      <button
        onClick={() => onUpdate(fact.id, { pinned: !fact.pinned })}
        className={`shrink-0 mt-0.5 text-sm transition-colors ${fact.pinned ? 'text-yellow-400' : 'text-gray-700 hover:text-gray-400'}`}
        title={fact.pinned ? 'Unpin' : 'Pin (mark as high-importance)'}
      >
        ★
      </button>
      <div className="flex-1 min-w-0">
        <p
          className="text-sm text-gray-200 cursor-text"
          onClick={() => setEditing(true)}
        >
          {fact.content}
        </p>
        {fact.source && fact.source !== 'manual' && (
          <span className="inline-block mt-1 text-[10px] uppercase tracking-wider text-gray-600">
            {SOURCE_LABELS[fact.source] || fact.source}
          </span>
        )}
      </div>
      <div className="opacity-0 group-hover:opacity-100 transition-opacity flex gap-1 shrink-0">
        <button
          onClick={() => setEditing(true)}
          className="text-xs text-gray-500 hover:text-white px-1.5"
          title="Edit"
        >
          ✎
        </button>
        <button
          onClick={() => {
            if (confirm('Delete this fact?')) onDelete(fact.id);
          }}
          className="text-xs text-gray-500 hover:text-red-400 px-1.5"
          title="Delete"
        >
          ✕
        </button>
      </div>
    </div>
  );
}

function ReviewModal({
  facts, onChange, onSave, onCancel, isSaving,
}: {
  facts: { category: string; content: string; selected: boolean }[];
  onChange: (facts: { category: string; content: string; selected: boolean }[]) => void;
  onSave: () => void;
  onCancel: () => void;
  isSaving: boolean;
}) {
  const selectedCount = facts.filter(f => f.selected).length;

  function updateFact(i: number, patch: Partial<{ category: string; content: string; selected: boolean }>) {
    onChange(facts.map((f, idx) => idx === i ? { ...f, ...patch } : f));
  }

  function selectAll(v: boolean) {
    onChange(facts.map(f => ({ ...f, selected: v })));
  }

  return (
    <div className="fixed inset-0 z-[60] bg-gray-950/95 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[90vh] bg-gray-900 rounded-xl border border-gray-700 flex flex-col">
        <div className="px-6 py-4 border-b border-gray-800 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">Review extracted facts</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {selectedCount} of {facts.length} selected. Edit or deselect anything off.
            </p>
          </div>
          <div className="flex gap-2 text-xs">
            <button onClick={() => selectAll(true)} className="text-gray-400 hover:text-white">All</button>
            <button onClick={() => selectAll(false)} className="text-gray-400 hover:text-white">None</button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-2">
          {facts.map((f, i) => (
            <div
              key={i}
              className={`rounded-lg border p-3 transition-colors ${f.selected ? 'border-indigo-500/40 bg-indigo-500/5' : 'border-gray-800 bg-gray-950/50 opacity-50'}`}
            >
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={f.selected}
                  onChange={(e) => updateFact(i, { selected: e.target.checked })}
                  className="mt-1 shrink-0 accent-indigo-500"
                />
                <div className="flex-1 space-y-2">
                  <select
                    value={f.category}
                    onChange={(e) => updateFact(i, { category: e.target.value })}
                    className="bg-gray-800 rounded-md px-2 py-1 text-xs text-gray-300 border border-gray-700"
                    disabled={!f.selected}
                  >
                    {CATEGORIES.map(c => (
                      <option key={c.key} value={c.key}>{c.label}</option>
                    ))}
                  </select>
                  <textarea
                    value={f.content}
                    onChange={(e) => updateFact(i, { content: e.target.value })}
                    className="w-full bg-gray-800 rounded-md px-2.5 py-1.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-y"
                    rows={2}
                    disabled={!f.selected}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="px-6 py-4 border-t border-gray-800 flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-white transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={onSave}
            disabled={isSaving || selectedCount === 0}
            className="px-4 py-2 rounded-lg text-sm bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors disabled:opacity-50"
          >
            {isSaving ? 'Saving...' : `Add ${selectedCount} fact${selectedCount === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}

export { CATEGORY_LABELS };

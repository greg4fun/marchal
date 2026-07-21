import { useState, useEffect, useCallback } from 'react';
import { api } from '../../lib/api';

// ─── Types ──────────────────────────────────────────────

interface InboxItem {
  issueId: string;
  companyId: string;
  companyName: string;
  companyKey: string;
  originalTitle: string;
  priority: string;
  summary: string;
  question: string;
  options: string[] | null;
  estimatedTime: string;
  commentCount: number;
  createdAt: string;
  summarized: boolean;
}

const PRIORITY_COLORS: Record<string, { bg: string; text: string }> = {
  critical: { bg: 'bg-red-500/20', text: 'text-red-400' },
  high: { bg: 'bg-orange-500/20', text: 'text-orange-400' },
  medium: { bg: 'bg-yellow-500/20', text: 'text-yellow-400' },
  low: { bg: 'bg-blue-500/20', text: 'text-blue-400' },
};

const TIME_COLORS: Record<string, string> = {
  '30s': 'text-green-400',
  '1min': 'text-green-400',
  '5min': 'text-yellow-400',
  '10min': 'text-orange-400',
};

function getSubmittedIds(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem('agent-inbox-submitted') || '[]')); } catch { return new Set(); }
}
function markSubmitted(id: string) {
  const ids = getSubmittedIds(); ids.add(id);
  localStorage.setItem('agent-inbox-submitted', JSON.stringify([...ids]));
}

function rawToItem(r: any): InboxItem {
  return {
    issueId: r.id,
    companyId: r.companyId,
    companyName: r.companyName,
    companyKey: r.companyKey,
    originalTitle: r.title,
    priority: r.priority || 'medium',
    summary: '',
    question: r.title,
    options: null,
    estimatedTime: '',
    commentCount: 0,
    createdAt: r.createdAt,
    summarized: false,
  };
}

// ─── Main Component ─────────────────────────────────────

export function AgentInbox() {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [summarizing, setSummarizing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [response, setResponse] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load raw issues on mount (fast)
  const loadRawIssues = useCallback(async () => {
    try {
      const raw = await api.getAgentInboxIssues();
      setItems(raw.map(rawToItem));
    } catch {
      setError('Failed to load agent questions');
    }
    setLoading(false);
  }, []);

  // Summarize via Claude (slow, on-demand)
  const summarizeAll = useCallback(async () => {
    setSummarizing(true);
    setError(null);
    try {
      const result = await api.getAgentInboxSummaries();
      setItems(result.map((s: any) => ({ ...s, summarized: true })));
    } catch (err: any) {
      setError('Summarization failed — showing raw issues. ' + (err.message || ''));
    }
    setSummarizing(false);
  }, []);

  useEffect(() => { loadRawIssues(); }, [loadRawIssues]);

  const submittedIds = getSubmittedIds();
  const pending = items.filter(s => !submittedIds.has(s.issueId));
  const selected = pending.find(s => s.issueId === selectedId);
  const hasSummaries = pending.some(s => s.summarized);

  // Group by company
  const grouped: Record<string, InboxItem[]> = {};
  for (const s of pending) {
    if (!grouped[s.companyName]) grouped[s.companyName] = [];
    grouped[s.companyName].push(s);
  }

  async function handleSubmit(responseText: string) {
    if (!selected || !responseText.trim()) return;
    setSubmitting(true);
    try {
      await api.submitAgentInboxResponse(selected.companyId, selected.issueId, {
        response: { answer: responseText.trim() },
        originalTitle: selected.originalTitle,
      });
      markSubmitted(selected.issueId);
      setSubmitSuccess(selected.question);
      setSelectedId(null);
      setResponse('');
      setTimeout(() => setSubmitSuccess(null), 5000);
      setItems(prev => prev.filter(s => s.issueId !== selected.issueId));
    } catch (err: any) {
      setError(err.message);
    }
    setSubmitting(false);
  }

  if (loading) return <div className="flex items-center justify-center h-64 text-gray-500">Loading agent questions...</div>;

  return (
    <div className="space-y-6">
      {submitSuccess && (
        <div className="bg-green-500/10 border border-green-500/20 rounded-lg px-4 py-2.5 text-sm text-green-400">
          Response submitted for: {submitSuccess}
        </div>
      )}
      {error && (
        <div className="bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-2.5 text-sm text-red-400">
          {error}
          <button onClick={() => setError(null)} className="ml-2 text-red-500 hover:text-red-300">dismiss</button>
        </div>
      )}

      <div className="flex items-center justify-between">
        <div className="text-xs text-gray-500 uppercase tracking-wider">
          {pending.length} pending question{pending.length !== 1 ? 's' : ''}
          {hasSummaries && <span className="ml-2 text-indigo-400">AI summarized</span>}
        </div>
        <div className="flex items-center gap-3">
          {pending.length > 0 && !hasSummaries && (
            <button
              onClick={summarizeAll}
              disabled={summarizing}
              className="text-xs px-3 py-1.5 rounded-lg bg-indigo-600/10 border border-indigo-500/30 text-indigo-400 hover:bg-indigo-600/20 transition-colors disabled:opacity-50"
            >
              {summarizing ? 'Summarizing with AI...' : 'Summarize with AI'}
            </button>
          )}
          <button
            onClick={() => { loadRawIssues(); }}
            className="text-xs text-gray-500 hover:text-gray-300 transition-colors"
          >
            Refresh
          </button>
        </div>
      </div>

      {summarizing && (
        <div className="bg-indigo-500/10 border border-indigo-500/20 rounded-lg px-4 py-3 text-sm text-indigo-300 flex items-center gap-3">
          <div className="animate-spin w-4 h-4 border-2 border-indigo-400 border-t-transparent rounded-full" />
          Summarizing {pending.length} issue{pending.length !== 1 ? 's' : ''} with Claude — this may take 30-60 seconds...
        </div>
      )}

      {pending.length === 0 && !summarizing && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-8 text-center">
          <div className="text-3xl mb-2">&#x2705;</div>
          <p className="text-gray-400 text-sm">No pending questions</p>
          <p className="text-gray-600 text-xs mt-1">Agents are working autonomously</p>
        </div>
      )}

      <div className="flex gap-6 min-h-[400px]">
        {/* Left: question list */}
        <div className="w-80 flex-shrink-0 space-y-2 overflow-y-auto max-h-[700px]">
          {Object.entries(grouped).map(([company, companyItems]) => (
            <div key={company}>
              <div className="text-xs text-gray-500 font-medium mb-1.5">{company} ({companyItems.length})</div>
              {companyItems.map(item => {
                const pColor = PRIORITY_COLORS[item.priority] || PRIORITY_COLORS.medium;
                const tColor = TIME_COLORS[item.estimatedTime] || 'text-gray-500';
                return (
                  <button
                    key={item.issueId}
                    onClick={() => { setSelectedId(item.issueId); setResponse(''); }}
                    className={`w-full text-left px-3 py-2.5 rounded-lg mb-1.5 border transition-colors ${
                      selectedId === item.issueId
                        ? 'bg-indigo-600/10 border-indigo-500/30 text-white'
                        : 'bg-gray-900 border-gray-800 text-gray-300 hover:border-gray-700'
                    }`}
                  >
                    <div className="text-sm font-medium line-clamp-2">{item.question}</div>
                    <div className="flex items-center gap-2 mt-1">
                      <span className={`text-[10px] px-1.5 py-0.5 rounded ${pColor.bg} ${pColor.text}`}>
                        {item.priority}
                      </span>
                      {item.estimatedTime && <span className={`text-[10px] ${tColor}`}>{item.estimatedTime}</span>}
                      {item.commentCount > 0 && (
                        <span className="text-[10px] text-gray-600">{item.commentCount} comments</span>
                      )}
                      {item.summarized && <span className="text-[10px] text-indigo-400/60">AI</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* Right: question detail + response */}
        <div className="flex-1 overflow-y-auto max-h-[700px]">
          {!selected ? (
            <div className="flex items-center justify-center h-full text-gray-600">
              <div className="text-center">
                <div className="text-4xl mb-3">&#128172;</div>
                <p>Select a question to respond</p>
              </div>
            </div>
          ) : (
            <div className="bg-gray-900 border border-gray-800 rounded-lg p-6 space-y-5">
              {/* Header */}
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xs text-gray-500">{selected.companyName}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded ${(PRIORITY_COLORS[selected.priority] || PRIORITY_COLORS.medium).bg} ${(PRIORITY_COLORS[selected.priority] || PRIORITY_COLORS.medium).text}`}>
                    {selected.priority}
                  </span>
                  {selected.estimatedTime && (
                    <span className={`text-[10px] ${TIME_COLORS[selected.estimatedTime] || 'text-gray-500'}`}>
                      ~{selected.estimatedTime}
                    </span>
                  )}
                </div>
                {selected.summary && <p className="text-sm text-gray-500 mt-2">{selected.summary}</p>}
              </div>

              {/* The question */}
              <div className="bg-gray-800/50 border border-gray-700 rounded-lg p-4">
                <div className="text-lg font-medium text-white">{selected.question}</div>
              </div>

              {/* Quick options */}
              {selected.options && selected.options.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs text-gray-500 uppercase tracking-wider">Quick reply</div>
                  <div className="flex flex-wrap gap-2">
                    {selected.options.map((opt, i) => (
                      <button
                        key={i}
                        onClick={() => handleSubmit(opt)}
                        disabled={submitting}
                        className="px-4 py-2.5 rounded-lg bg-indigo-600/10 border border-indigo-500/30 text-indigo-300 hover:bg-indigo-600/20 hover:text-white text-sm font-medium transition-colors disabled:opacity-50"
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Free-text response */}
              <div className="space-y-2">
                <div className="text-xs text-gray-500 uppercase tracking-wider">
                  {selected.options ? 'Or type a custom response' : 'Your response'}
                </div>
                <textarea
                  value={response}
                  onChange={e => setResponse(e.target.value)}
                  placeholder="Type your answer..."
                  rows={3}
                  className="w-full bg-gray-800 rounded-lg px-4 py-3 text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y text-sm border border-gray-700"
                  onKeyDown={e => { if (e.key === 'Enter' && e.metaKey && response.trim()) handleSubmit(response); }}
                />
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => handleSubmit(response)}
                  disabled={submitting || !response.trim()}
                  className="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm transition-colors disabled:opacity-50"
                >
                  {submitting ? 'Submitting...' : 'Submit'}
                </button>
                <button
                  onClick={() => { setSelectedId(null); setResponse(''); }}
                  className="px-4 py-2.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm transition-colors"
                >
                  Skip
                </button>
              </div>

              {/* Original issue reference */}
              {selected.summarized && (
                <div className="text-[11px] text-gray-600 pt-2 border-t border-gray-800">
                  Original: {selected.originalTitle}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { useBrowserSessions, useBrowserSnapshots, useDeleteBrowserSnapshot, useBrowserHistoryStats, useBrowsers } from '../../hooks/useProjects';
import { api } from '../../lib/api';
import { MemoriesTab } from './MemoriesTab';

const CATEGORY_COLORS: Record<string, { bg: string; text: string }> = {
  development: { bg: 'bg-indigo-500/20', text: 'text-indigo-400' },
  documentation: { bg: 'bg-cyan-500/20', text: 'text-cyan-400' },
  communication: { bg: 'bg-amber-500/20', text: 'text-amber-400' },
  social: { bg: 'bg-purple-500/20', text: 'text-purple-400' },
  media: { bg: 'bg-red-500/20', text: 'text-red-400' },
  productivity: { bg: 'bg-green-500/20', text: 'text-green-400' },
  other: { bg: 'bg-gray-500/20', text: 'text-gray-400' },
};

function parseJson(str: string, fallback: any = null) {
  try { return JSON.parse(str); } catch { return fallback; }
}

export function BrowserDashboard() {
  const { data: sessions = [], isLoading } = useBrowserSessions();
  const { data: snapshots = [] } = useBrowserSnapshots();
  const deleteSnapshot = useDeleteBrowserSnapshot();
  const { data: historyStats } = useBrowserHistoryStats();
  const { data: browsers = [] } = useBrowsers();
  const [expandedSession, setExpandedSession] = useState<string | null>(null);
  const [expandedSnapshot, setExpandedSnapshot] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [searchResults, setSearchResults] = useState<any[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [arrangeMsg, setArrangeMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'sessions' | 'memories'>('sessions');

  const handleArrange = async () => {
    setArranging(true);
    setArrangeMsg(null);
    try {
      await api.arrangeDesktops('logical');
      setArrangeMsg('Queued — the extension will reorganize windows, then your desktops will be arranged.');
    } catch (e: any) {
      setArrangeMsg(`Failed: ${e?.message || 'unknown error'}`);
    } finally {
      setArranging(false);
      setTimeout(() => setArrangeMsg(null), 8000);
    }
  };

  if (isLoading) {
    return <div className="flex items-center justify-center h-64 text-gray-500">Loading...</div>;
  }

  const latest = sessions[0];
  const latestRaw = latest ? parseJson(latest.raw_data, {}) : {};
  const history: any[] = latestRaw.history || [];
  const topHistoryDomains: any[] = latestRaw.topHistoryDomains || [];

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-white">Browser</h1>
          <p className="text-gray-400 text-sm mt-1">Session data and browsing history from the marshal extension</p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
        <button
          onClick={handleArrange}
          disabled={arranging}
          className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white text-sm font-medium transition-colors"
          title="Reorganize tabs into one window per group and lay them out across macOS desktops (needs the local spaces daemon running)"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 5a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM13 5a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1h-5a1 1 0 01-1-1V5zM4 14a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1H5a1 1 0 01-1-1v-5zM13 14a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1h-5a1 1 0 01-1-1v-5z" />
          </svg>
          {arranging ? 'Arranging…' : 'Arrange desktops'}
        </button>
        {/* Served as a static asset from apps/web/public — regenerate with scripts/pack-extension.sh */}
        <a
          href="/marshal-extension.zip"
          download="marshal-extension.zip"
          className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors flex-shrink-0"
          title="Download the Chrome extension (.zip) to install on this or another computer"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0l-4-4m4 4l4-4M4 21h16" />
          </svg>
          Download extension
        </a>
        </div>
      </div>
      {arrangeMsg && (
        <div className="text-sm text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3.5 py-2">
          {arrangeMsg}
        </div>
      )}

      {/* Subtabs */}
      <div className="border-b border-gray-800">
        <div className="flex gap-1">
          {(['sessions', 'memories'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-2 text-sm font-medium capitalize border-b-2 transition-colors ${
                activeTab === tab
                  ? 'border-indigo-500 text-white'
                  : 'border-transparent text-gray-500 hover:text-gray-300'
              }`}
            >
              {tab === 'sessions' ? 'Sessions' : 'AI Memories'}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'memories' && <MemoriesTab />}

      {activeTab === 'sessions' && (
      <>
      {/* Setup instructions if no data */}
      {sessions.length === 0 && snapshots.length === 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-6 text-center">
          <div className="text-4xl mb-3">&#x1F310;</div>
          <p className="text-gray-400 mb-2">No browser data yet</p>
          <p className="text-sm text-gray-500 mb-4">Install the marshal browser extension to send session data here.</p>
          <div className="bg-gray-800 rounded-lg p-4 text-left max-w-md mx-auto">
            <p className="text-xs text-gray-500 uppercase tracking-wider mb-2">Setup</p>
            <ol className="text-sm text-gray-300 space-y-1 list-decimal list-inside">
              <li>
                <a href="/marshal-extension.zip" download="marshal-extension.zip" className="text-indigo-400 hover:text-indigo-300 underline">Download the extension</a>
                {' '}and unzip it (you'll get a <code className="text-xs bg-gray-900 px-1 rounded">browser-extension</code> folder)
              </li>
              <li>Open <code className="text-xs bg-gray-900 px-1 rounded">chrome://extensions</code></li>
              <li>Enable Developer Mode</li>
              <li>Click "Load Unpacked"</li>
              <li>Select the unzipped <code className="text-xs bg-gray-900 px-1 rounded">browser-extension/</code> folder</li>
              <li>Click the extension icon, go to Config tab</li>
              <li>Enter your API token and save</li>
            </ol>
          </div>
          <div className="mt-4">
            <a
              href="/marshal-extension.zip"
              download="marshal-extension.zip"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0l-4-4m4 4l4-4M4 21h16" />
              </svg>
              Download extension (.zip)
            </a>
          </div>
        </div>
      )}

      {/* Latest session */}
      {latest && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-white">Latest Session</h2>
            <span className="text-xs text-gray-500">{new Date(latest.created_at).toLocaleString()}</span>
          </div>

          {/* Stats */}
          <div className={`grid ${history.length > 0 ? 'grid-cols-4' : 'grid-cols-3'} gap-4 mb-4`}>
            <div className="bg-gray-800 rounded-lg p-3 text-center">
              <div className="text-2xl font-bold text-indigo-400">{latest.total_tabs}</div>
              <div className="text-xs text-gray-500">Open Tabs</div>
            </div>
            <div className="bg-gray-800 rounded-lg p-3 text-center">
              <div className="text-2xl font-bold text-indigo-400">{latest.windows}</div>
              <div className="text-xs text-gray-500">Windows</div>
            </div>
            <div className="bg-gray-800 rounded-lg p-3 text-center">
              <div className="text-2xl font-bold text-indigo-400">{latest.unique_domains}</div>
              <div className="text-xs text-gray-500">Domains</div>
            </div>
            {history.length > 0 && (
              <div className="bg-gray-800 rounded-lg p-3 text-center">
                <div className="text-2xl font-bold text-cyan-400">{history.length}</div>
                <div className="text-xs text-gray-500">History (7d)</div>
              </div>
            )}
          </div>

          {/* Categories */}
          {(() => {
            const cats = parseJson(latest.categories, {});
            return Object.keys(cats).length > 0 ? (
              <div className="mb-4">
                <div className="text-xs text-gray-500 uppercase tracking-wider mb-2">Tab Categories</div>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(cats).map(([cat, data]: [string, any]) => {
                    const c = CATEGORY_COLORS[cat] || CATEGORY_COLORS.other;
                    return <span key={cat} className={`px-2.5 py-1 rounded-full text-xs font-medium ${c.bg} ${c.text}`}>{cat}: {data.count}</span>;
                  })}
                </div>
              </div>
            ) : null;
          })()}

          {/* Top domains (open tabs) */}
          {(() => {
            const domains = parseJson(latest.top_domains, []);
            return domains.length > 0 ? (
              <div className="mb-4">
                <div className="text-xs text-gray-500 uppercase tracking-wider mb-2">Top Domains (Open Tabs)</div>
                <div className="space-y-1">
                  {domains.slice(0, 10).map((d: any, i: number) => (
                    <div key={i} className="flex items-center justify-between text-sm">
                      <span className="text-gray-300 font-mono text-xs">{d.domain}</span>
                      <span className="text-gray-500 text-xs">{d.count} tab{d.count !== 1 ? 's' : ''}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null;
          })()}

          {/* Tab details by category */}
          {(() => {
            const cats = parseJson(latest.categories, {});
            const hasTabs = Object.values(cats).some((d: any) => d.tabs?.length > 0);
            return hasTabs ? (
              <div className="border-t border-gray-800 pt-4 mt-4">
                <div className="text-xs text-gray-500 uppercase tracking-wider mb-2">Open Tabs by Category</div>
                {Object.entries(cats).map(([cat, data]: [string, any]) => {
                  if (!data.tabs?.length) return null;
                  const c = CATEGORY_COLORS[cat] || CATEGORY_COLORS.other;
                  return (
                    <div key={cat} className="mb-3">
                      <div className={`text-xs font-medium mb-1 ${c.text}`}>{cat} ({data.count})</div>
                      <div className="space-y-0.5 ml-2">
                        {data.tabs.slice(0, 8).map((t: any, i: number) => (
                          <div key={i} className="text-xs text-gray-400 truncate">
                            <a href={t.url} target="_blank" rel="noopener" className="hover:text-indigo-400 transition-colors">{t.title || t.url}</a>
                          </div>
                        ))}
                        {data.tabs.length > 8 && <div className="text-xs text-gray-600">...and {data.tabs.length - 8} more</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null;
          })()}
        </div>
      )}

      {/* Browsing History */}
      {history.length > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-white">Browsing History (7 days)</h2>
            <button
              onClick={() => setShowHistory(!showHistory)}
              className="text-xs text-gray-500 hover:text-gray-300 transition-colors"
            >
              {showHistory ? 'Hide' : `Show all ${history.length}`}
            </button>
          </div>

          {/* Top history domains */}
          {topHistoryDomains.length > 0 && (
            <div className="mb-4">
              <div className="text-xs text-gray-500 uppercase tracking-wider mb-2">Most Visited Domains</div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1">
                {topHistoryDomains.slice(0, 20).map((d: any, i: number) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <span className="text-gray-300 font-mono text-xs truncate">{d.domain}</span>
                    <span className="text-cyan-400/70 text-xs ml-2">{d.visits} visits</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Full history list */}
          {showHistory && (
            <div className="border-t border-gray-800 pt-4 mt-4 max-h-96 overflow-y-auto space-y-1">
              {history.map((h: any, i: number) => (
                <div key={i} className="flex items-center gap-3 text-xs py-1">
                  <span className="text-gray-600 font-mono w-28 flex-shrink-0">
                    {h.lastVisitTime ? new Date(h.lastVisitTime).toLocaleString() : ''}
                  </span>
                  <a href={h.url} target="_blank" rel="noopener" className="text-gray-400 hover:text-indigo-400 truncate flex-1 transition-colors">
                    {h.title || h.url}
                  </a>
                  <span className="text-gray-600 flex-shrink-0">{h.visitCount}x</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Full Browser History (from sync) */}
      {historyStats && historyStats.totalEntries > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-semibold text-white">Full Browser History</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                {historyStats.totalEntries.toLocaleString()} entries across {browsers.length} browser{browsers.length !== 1 ? 's' : ''}
              </p>
            </div>
          </div>

          {/* Browsers */}
          {browsers.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-4">
              {browsers.map((b: any) => (
                <span key={b.id} className="px-2.5 py-1 rounded-full text-xs bg-gray-800 text-gray-300 font-mono">
                  {b.id} <span className="text-gray-500">({b.history_count} entries, last sync {b.last_sync_at ? new Date(b.last_sync_at).toLocaleDateString() : 'never'})</span>
                </span>
              ))}
            </div>
          )}

          {/* Search */}
          <div className="flex gap-2 mb-4">
            <input
              type="text"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              onKeyDown={async (e) => {
                if (e.key === 'Enter' && historySearch.trim()) {
                  setSearching(true);
                  const results = await api.searchBrowserHistory({ search: historySearch.trim(), limit: 50 });
                  setSearchResults(results);
                  setSearching(false);
                }
              }}
              placeholder="Search history..."
              className="flex-1 bg-gray-800 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
            />
            <button
              onClick={async () => {
                if (!historySearch.trim()) { setSearchResults(null); return; }
                setSearching(true);
                const results = await api.searchBrowserHistory({ search: historySearch.trim(), limit: 50 });
                setSearchResults(results);
                setSearching(false);
              }}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors"
            >
              {searching ? '...' : 'Search'}
            </button>
          </div>

          {/* Search results */}
          {searchResults && (
            <div className="mb-4 border border-indigo-500/20 rounded-lg">
              <div className="px-3 py-2 text-xs text-indigo-400 border-b border-indigo-500/20">
                {searchResults.length} results for "{historySearch}"
                <button onClick={() => { setSearchResults(null); setHistorySearch(''); }} className="ml-2 text-gray-500 hover:text-gray-300">Clear</button>
              </div>
              <div className="max-h-60 overflow-y-auto">
                {searchResults.map((h: any, i: number) => (
                  <div key={i} className="flex items-center gap-3 px-3 py-1.5 text-xs border-b border-gray-800/50 last:border-0">
                    <span className="text-gray-600 font-mono w-24 flex-shrink-0">{h.last_visit_time ? new Date(h.last_visit_time).toLocaleDateString() : ''}</span>
                    <a href={h.url} target="_blank" rel="noopener" className="text-gray-300 hover:text-indigo-400 truncate flex-1 transition-colors">{h.title || h.url}</a>
                    <span className="text-gray-600 flex-shrink-0">{h.visit_count}x</span>
                    <span className="text-gray-700 font-mono text-[10px] flex-shrink-0">{h.browser_id}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Top domains from full history */}
          {historyStats.topDomains?.length > 0 && (
            <div>
              <div className="text-xs text-gray-500 uppercase tracking-wider mb-2">Most Visited Domains (All Time)</div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1">
                {historyStats.topDomains.slice(0, 30).map((d: any, i: number) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <button
                      className="text-gray-300 font-mono text-xs truncate hover:text-indigo-400 transition-colors text-left"
                      onClick={async () => {
                        setSearching(true);
                        setHistorySearch(d.domain);
                        const results = await api.searchBrowserHistory({ domain: d.domain, limit: 50 });
                        setSearchResults(results);
                        setSearching(false);
                      }}
                    >
                      {d.domain}
                    </button>
                    <span className="text-cyan-400/70 text-xs ml-2">{d.visits} visits ({d.pages} pages)</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Session history */}
      {sessions.length > 1 && (
        <div>
          <h2 className="text-lg font-semibold text-white mb-3">Previous Sessions</h2>
          <div className="space-y-2">
            {sessions.slice(1).map((s: any) => {
              const isExpanded = expandedSession === s.id;
              const sRaw = parseJson(s.raw_data, {});
              const sHistory = sRaw.history || [];
              return (
                <div key={s.id} className="bg-gray-900 border border-gray-800 rounded-lg overflow-hidden">
                  <button
                    className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-gray-800/50 transition-colors"
                    onClick={() => setExpandedSession(isExpanded ? null : s.id)}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-sm text-gray-500">{isExpanded ? '▼' : '▶'}</span>
                      <span className="text-sm text-gray-300">
                        {s.total_tabs} tabs, {s.windows} windows, {s.unique_domains} domains
                        {sHistory.length > 0 && <span className="text-cyan-400/70 ml-1">+ {sHistory.length} history</span>}
                      </span>
                    </div>
                    <span className="text-xs text-gray-500">{new Date(s.created_at).toLocaleString()}</span>
                  </button>
                  {isExpanded && (
                    <div className="border-t border-gray-800 px-4 py-3">
                      <div className="flex flex-wrap gap-2 mb-2">
                        {(() => {
                          const cats = parseJson(s.categories, {});
                          return Object.entries(cats).map(([cat, data]: [string, any]) => {
                            const c = CATEGORY_COLORS[cat] || CATEGORY_COLORS.other;
                            return <span key={cat} className={`px-2 py-0.5 rounded text-[10px] ${c.bg} ${c.text}`}>{cat}: {data.count}</span>;
                          });
                        })()}
                      </div>
                      <div className="space-y-0.5">
                        {parseJson(s.top_domains, []).slice(0, 5).map((d: any, i: number) => (
                          <div key={i} className="flex items-center justify-between text-xs">
                            <span className="text-gray-400 font-mono">{d.domain}</span>
                            <span className="text-gray-600">{d.count}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Snapshots */}
      {snapshots.length > 0 && (
        <div>
          <h2 className="text-lg font-semibold text-white mb-3">Saved Snapshots</h2>
          <div className="space-y-2">
            {snapshots.map((snap: any) => {
              const isExpanded = expandedSnapshot === snap.id;
              const tabs = parseJson(snap.tabs, []);
              return (
                <div key={snap.id} className="bg-gray-900 border border-gray-800 rounded-lg overflow-hidden">
                  <div className="px-4 py-3 flex items-center justify-between">
                    <button className="flex items-center gap-3 text-left flex-1" onClick={() => setExpandedSnapshot(isExpanded ? null : snap.id)}>
                      <span className="text-sm text-gray-500">{isExpanded ? '▼' : '▶'}</span>
                      <div>
                        <span className="text-sm font-medium text-white">{snap.name}</span>
                        <span className="text-xs text-gray-500 ml-2">{tabs.length} tabs</span>
                      </div>
                    </button>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-gray-500">{new Date(snap.created_at).toLocaleDateString()}</span>
                      <button onClick={() => { if (confirm('Delete this snapshot?')) deleteSnapshot.mutate(snap.id); }} className="p-1 text-gray-600 hover:text-red-400 transition-colors">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                      </button>
                    </div>
                  </div>
                  {isExpanded && tabs.length > 0 && (
                    <div className="border-t border-gray-800 px-4 py-3 space-y-1 max-h-60 overflow-y-auto">
                      {tabs.map((t: any, i: number) => (
                        <div key={i} className="text-xs text-gray-400 truncate">
                          <a href={t.url} target="_blank" rel="noopener" className="hover:text-indigo-400 transition-colors">{t.title || t.url}</a>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}

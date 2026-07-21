import { useState, useEffect } from 'react';
import { api } from '../../lib/api';
import { AgentInbox } from './AgentInbox';

const COMPANY_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  legal: { bg: 'bg-amber-500/10', text: 'text-amber-400', border: 'border-amber-500/20' },
  capital: { bg: 'bg-green-500/10', text: 'text-green-400', border: 'border-green-500/20' },
  growth: { bg: 'bg-purple-500/10', text: 'text-purple-400', border: 'border-purple-500/20' },
  cfo: { bg: 'bg-blue-500/10', text: 'text-blue-400', border: 'border-blue-500/20' },
  consulting: { bg: 'bg-indigo-500/10', text: 'text-indigo-400', border: 'border-indigo-500/20' },
};

export function OrchestratorDashboard() {
  const [command, setCommand] = useState('');
  const [selectedCompany, setSelectedCompany] = useState('');
  const [dispatching, setDispatching] = useState(false);
  const [lastResult, setLastResult] = useState<any>(null);
  const [companies, setCompanies] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [status, setStatus] = useState<any>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  useEffect(() => {
    api.orchestratorCompanies().then(setCompanies);
    api.orchestratorHistory(20).then(setHistory);
  }, []);

  async function handleDispatch() {
    if (!command.trim()) return;
    setDispatching(true);
    setLastResult(null);
    try {
      const result = await api.orchestratorDispatch(command.trim(), selectedCompany || undefined);
      setLastResult(result);
      setCommand('');
      api.orchestratorHistory(20).then(setHistory);
    } catch (err: any) {
      setLastResult({ error: err.message, dispatched: false });
    }
    setDispatching(false);
  }

  async function handleClassify() {
    if (!command.trim()) return;
    try {
      const result = await api.orchestratorClassify(command.trim());
      setSelectedCompany(result.company);
      setLastResult({ classification: result, dispatched: false });
    } catch (err: any) {
      setLastResult({ error: err.message });
    }
  }

  async function loadStatus() {
    setLoadingStatus(true);
    const s = await api.orchestratorStatus();
    setStatus(s);
    setLoadingStatus(false);
  }

  const [activeTab, setActiveTab] = useState<'dispatch' | 'inbox'>('dispatch');
  const [inboxCount, setInboxCount] = useState(0);

  useEffect(() => {
    api.getAgentInboxIssues().then(issues => setInboxCount(issues.length)).catch(() => {});
  }, []);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Paperclip</h1>
          <p className="text-gray-400 text-sm mt-1">AI company agents orchestration</p>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex gap-2 border-b border-gray-800 pb-0">
        <button
          onClick={() => setActiveTab('dispatch')}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'dispatch' ? 'border-indigo-500 text-white' : 'border-transparent text-gray-500 hover:text-gray-300'
          }`}
        >
          Dispatch
        </button>
        <button
          onClick={() => setActiveTab('inbox')}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'inbox' ? 'border-indigo-500 text-white' : 'border-transparent text-gray-500 hover:text-gray-300'
          }`}
        >
          Agent Inbox
          {inboxCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-amber-500/20 text-amber-400">{inboxCount}</span>
          )}
        </button>
      </div>

      {activeTab === 'inbox' && <AgentInbox />}

      {activeTab === 'dispatch' && <>

      {/* Command input */}
      <div className="bg-gray-900 border border-gray-800 rounded-lg p-5 space-y-4">
        <div>
          <label className="block text-xs text-gray-500 uppercase tracking-wider mb-2">Command</label>
          <textarea
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="e.g. Review our terms of service for GDPR compliance..."
            className="w-full bg-gray-800 rounded-lg px-4 py-3 text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y text-sm"
            rows={3}
            onKeyDown={(e) => { if (e.key === 'Enter' && e.metaKey) handleDispatch(); }}
          />
        </div>

        {/* Company selector */}
        <div>
          <label className="block text-xs text-gray-500 uppercase tracking-wider mb-2">Target Company (auto-classify if empty)</label>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setSelectedCompany('')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                !selectedCompany ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-400 hover:text-white'
              }`}
            >
              Auto
            </button>
            {companies.map((co: any) => {
              const colors = COMPANY_COLORS[co.key] || COMPANY_COLORS.consulting;
              return (
                <button
                  key={co.key}
                  onClick={() => setSelectedCompany(co.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    selectedCompany === co.key ? `${colors.bg} ${colors.text} border ${colors.border}` : 'bg-gray-800 text-gray-400 hover:text-white'
                  }`}
                >
                  {co.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-2">
          <button
            onClick={handleDispatch}
            disabled={!command.trim() || dispatching}
            className="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm transition-colors disabled:opacity-50"
          >
            {dispatching ? 'Dispatching...' : 'Send to Paperclip'}
          </button>
          <button
            onClick={handleClassify}
            disabled={!command.trim()}
            className="px-4 py-2.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm transition-colors disabled:opacity-50"
          >
            Classify Only
          </button>
        </div>

        {/* Result */}
        {lastResult && (
          <div className={`rounded-lg p-4 ${lastResult.dispatched ? 'bg-green-500/10 border border-green-500/20' : lastResult.error ? 'bg-red-500/10 border border-red-500/20' : 'bg-gray-800 border border-gray-700'}`}>
            {lastResult.dispatched && (
              <>
                <div className="text-sm text-green-400 font-medium">Dispatched to {lastResult.company}</div>
                {lastResult.result?.id && <div className="text-xs text-gray-400 mt-1">Issue ID: {lastResult.result.id}</div>}
                {lastResult.result?.title && <div className="text-xs text-gray-300 mt-1">{lastResult.result.title}</div>}
              </>
            )}
            {lastResult.error && <div className="text-sm text-red-400">{lastResult.error}</div>}
            {lastResult.classification && !lastResult.dispatched && (
              <div>
                <div className="text-sm text-gray-300">Would route to: <span className="text-indigo-400 font-medium">{lastResult.classification.company_name || lastResult.classification.company}</span></div>
                <div className="text-xs text-gray-500 mt-1">Confidence: {Math.round((lastResult.classification.confidence || 0) * 100)}% — {lastResult.classification.reasoning}</div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Company status */}
      <div className="bg-gray-900 border border-gray-800 rounded-lg p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">Company Status</h2>
          <button
            onClick={loadStatus}
            disabled={loadingStatus}
            className="text-xs text-gray-500 hover:text-gray-300 transition-colors"
          >
            {loadingStatus ? 'Checking...' : 'Check Status'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(status?.companies || companies).map((co: any) => {
            const colors = COMPANY_COLORS[co.key] || COMPANY_COLORS.consulting;
            const isOnline = co.status === 'online';
            return (
              <div key={co.key} className={`rounded-lg p-3 ${colors.bg} border ${colors.border}`}>
                <div className="flex items-center gap-2">
                  <div className={`w-2 h-2 rounded-full ${isOnline ? 'bg-green-400' : co.status === 'unknown' ? 'bg-gray-500' : 'bg-red-400'}`} />
                  <span className={`text-sm font-medium ${colors.text}`}>{co.name}</span>
                </div>
                {co.status && co.status !== 'unknown' && (
                  <div className="text-xs text-gray-500 mt-1">{co.status}</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Dispatch history */}
      {history.length > 0 && (
        <div>
          <h2 className="text-lg font-semibold text-white mb-3">Dispatch History</h2>
          <div className="space-y-2">
            {history.map((h: any) => {
              const colors = COMPANY_COLORS[h.company_key] || COMPANY_COLORS.consulting;
              return (
                <div key={h.id} className="bg-gray-900 border border-gray-800 rounded-lg px-4 py-3 flex items-center gap-3">
                  <div className={`w-2 h-2 rounded-full flex-shrink-0 ${h.status === 'success' ? 'bg-green-400' : 'bg-red-400'}`} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-gray-300 truncate">{h.command}</div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      <span className={colors.text}>{h.company_name}</span>
                      <span className="mx-1.5">&middot;</span>
                      {new Date(h.created_at).toLocaleString()}
                      {h.error_message && <span className="text-red-400 ml-2">{h.error_message.substring(0, 40)}</span>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      </>}
    </div>
  );
}

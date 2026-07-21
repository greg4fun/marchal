import { useState, useEffect, useRef, useCallback } from 'react';
import { useBoardAgents, useCreateBoardAgent, useUpdateBoardAgent, useDeleteBoardAgent, useBoardQueries, useCreateBoardQuery, useCreateBoardQueryComment, useCreateBoardQueryAttachment, useDeleteBoardQueryAttachment, useMachines, useKillAgentSession, useAiMemories } from '../../hooks/useProjects';
import { api, defaultTerminalUrl } from '../../lib/api';
import { MarkdownPreview } from '../Shared/MarkdownPreview';
import { CFOTab } from '../CFO/CFOTab';
import { XtermPane, XtermPaneApi, TerminalSocketStatus, useEscExitsFullscreen, FULLSCREEN_CONTAINER_CLASS } from '../Shared/XtermPane';
import { sendPagifyToWebSocket } from '../../lib/pagify';
import { ChairmanChat } from '../Chairman/ChairmanChat';
import { MeetingsTab } from './MeetingsTab';
import { useSearchParams } from 'react-router-dom';

const DEFAULT_TERMINAL_URL = defaultTerminalUrl();

// Bare command names — resolved via PATH on whatever machine runs the agent.
// Per-agent overrides live on the agent row (cli_command) for exotic installs.
const PROVIDER_COMMANDS: Record<string, string> = {
  claude: 'claude',
  codex: 'codex',
  gemini: 'gemini',
  opencode: 'opencode',
  aider: 'aider',
  cline: 'cline',
  ollama: 'ollama run',
};

const PROVIDERS = ['claude', 'codex', 'gemini', 'opencode', 'aider', 'cline', 'ollama'];

const PROVIDER_COLORS: Record<string, string> = {
  claude: 'text-orange-400',
  codex: 'text-green-400',
  gemini: 'text-blue-400',
  opencode: 'text-purple-400',
  aider: 'text-cyan-400',
  cline: 'text-pink-400',
  ollama: 'text-yellow-400',
};

const STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  pending: { bg: 'bg-gray-500/20', text: 'text-gray-400' },
  running: { bg: 'bg-blue-500/20', text: 'text-blue-400' },
  completed: { bg: 'bg-green-500/20', text: 'text-green-400' },
  failed: { bg: 'bg-red-500/20', text: 'text-red-400' },
  timed_out: { bg: 'bg-yellow-500/20', text: 'text-yellow-400' },
  distributed: { bg: 'bg-indigo-500/20', text: 'text-indigo-400' },
  comment_pending: { bg: 'bg-amber-500/20', text: 'text-amber-400' },
};

// Wrapper that injects role+personality+guardrails per provider. Install with:
//   mkdir -p ~/.marshal/bin && ln -sf <repo>/scripts/marshal-board-agent.sh ~/.marshal/bin/marshal-board-agent.sh
const BOARD_AGENT_LAUNCHER = '~/.marshal/bin/marshal-board-agent.sh';

// ─── Ephemeral Terminal Component ───────────────────────────

export function BoardSessionTerminal({ sessionName, terminalUrl, label, height = 'h-80', cliCommand, cwd = '/tmp', killExisting = false, sessionType = 'board', onApiReady }: { sessionName: string; terminalUrl: string; label: string; height?: string; cliCommand?: string; cwd?: string; killExisting?: boolean; sessionType?: string; onApiReady?: (api: XtermPaneApi) => void }) {
  const paneRef = useRef<XtermPaneApi>(null);
  const [status, setStatus] = useState<TerminalSocketStatus>('disconnected');
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Esc exits fullscreen — but only when this terminal owns the fullscreen state
  // and Esc wasn't aimed at the terminal itself (shared guard from XtermPane).
  useEscExitsFullscreen(isFullscreen, () => setIsFullscreen(false));

  // Refit xterm after fullscreen toggles (ResizeObserver usually catches this, but
  // an explicit fit on the next frame avoids a brief blank/clipped state).
  useEffect(() => {
    const id = requestAnimationFrame(() => paneRef.current?.fit());
    return () => cancelAnimationFrame(id);
  }, [isFullscreen]);

  const getWsUrl = useCallback(() => {
    let url = terminalUrl;
    if (!url.startsWith('ws://') && !url.startsWith('wss://')) url = `ws://${url}`;
    return url;
  }, [terminalUrl]);
  const wsUrl = getWsUrl();

  // Capture killExisting once per pane mount (the restart flow passes true for a
  // single render, then remounts the terminal — mirrors the old effect closure).
  const killOnReadyRef = useRef(killExisting);

  const attach = useCallback((api: XtermPaneApi) => {
    api.send({
      type: 'attach',
      slug: sessionName,
      cwd,
      cols: api.cols() || 120,
      rows: api.rows() || 30,
      sessionType,
      cliCommand,
    });
    onApiReady?.(api);
  }, [sessionName, cwd, sessionType, cliCommand, onApiReady]);

  return (
    <div className={isFullscreen ? FULLSCREEN_CONTAINER_CLASS : "border-t border-gray-800"}>
      <div className="flex items-center gap-2 px-4 py-2 bg-gray-950/50">
        <div className={`w-2 h-2 rounded-full ${status === 'connected' ? 'bg-green-500' : status === 'connecting' ? 'bg-yellow-500 animate-pulse' : 'bg-red-500'}`} />
        <span className="text-[10px] text-gray-500 font-mono truncate">{sessionName} · {label} · {status}</span>
        <button
          onClick={() => sendPagifyToWebSocket(paneRef.current?.getWebSocket())}
          disabled={status !== 'connected'}
          className="ml-auto text-[10px] text-gray-500 hover:text-white transition-colors px-2 py-0.5 rounded hover:bg-gray-800 disabled:opacity-40"
          title="Ask the agent to turn its last output into a self-contained HTML page"
        >
          get pagify
        </button>
        <button
          onClick={() => setIsFullscreen(v => !v)}
          className="text-[10px] text-gray-500 hover:text-white transition-colors px-2 py-0.5 rounded hover:bg-gray-800"
          title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
        >
          {isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
        </button>
      </div>
      <XtermPane
        key={`${wsUrl}|${sessionName}`}
        ref={paneRef}
        wsUrl={wsUrl}
        fontSize={13}
        className={isFullscreen ? "flex-1 min-h-0" : height}
        onStatus={setStatus}
        onMessage={(msg, api) => {
          switch (msg.type) {
            case 'ready':
              if (killOnReadyRef.current) {
                api.send({ type: 'kill-session', slug: sessionName, sessionType });
                setTimeout(() => attach(api), 300);
              } else {
                attach(api);
              }
              return true;
            case 'error':
              api.write(`\r\n\x1b[31m[${msg.message}]\x1b[0m\r\n`);
              return true;
          }
        }}
      />
    </div>
  );
}

// ─── Helpers ────────────────────────────────────────────────

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(',')[1]); // strip data:...;base64, prefix
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

const CHAIRMAN_ACTION_BADGES: Record<string, { bg: string; text: string; label: string }> = {
  chairman_answered: { bg: 'bg-green-500/20', text: 'text-green-400', label: 'answered' },
  recalled_board: { bg: 'bg-amber-500/20', text: 'text-amber-400', label: 'recalled board' },
};

// Health is written by the doctor agent's daily pass (Settings → Improvement Book),
// so it is a verdict at rest, not a live probe — the tooltip carries the timestamp
// to keep that honest.
const HEALTH_BADGES: Record<string, { cls: string; label: string }> = {
  healthy: { cls: 'bg-emerald-500/15 text-emerald-400', label: 'healthy' },
  degraded: { cls: 'bg-amber-500/15 text-amber-400', label: 'degraded' },
  failing: { cls: 'bg-orange-500/15 text-orange-400', label: 'failing' },
  offline: { cls: 'bg-red-500/15 text-red-400', label: 'offline' },
  unknown: { cls: 'bg-gray-700/40 text-gray-500', label: 'unchecked' },
};

function AgentHealthBadge({ agent }: { agent: any }) {
  const badge = HEALTH_BADGES[agent.health_status] || HEALTH_BADGES.unknown;
  const when = agent.health_checked_at ? timeAgo(String(agent.health_checked_at).replace(' ', 'T') + 'Z') : 'never checked';
  return (
    <span
      className={`text-[10px] px-1.5 py-0.5 rounded ${badge.cls}`}
      title={`${agent.health_detail || 'No health check recorded yet.'}\nChecked by the doctor agent ${when}.`}
    >
      {badge.label}
    </span>
  );
}

// ─── Main Page ──────────────────────────────────────────────

// hiddenTabs: operator-mode adaptation injected by the shell (routeTable).
// In aggregate-constrained modes (CEO) the embedded Terminal + CFO-iframe tabs
// are hidden (docs/MODES.md D7); Admin mounts the full board.
export function BoardPage({ hiddenTabs = [] }: { hiddenTabs?: string[] } = {}) {
  const { data: agents = [], isLoading: agentsLoading } = useBoardAgents();
  const createAgent = useCreateBoardAgent();
  const updateAgent = useUpdateBoardAgent();
  const deleteAgent = useDeleteBoardAgent();
  const { data: queries = [], isLoading: queriesLoading } = useBoardQueries();
  const createQuery = useCreateBoardQuery();
  const createComment = useCreateBoardQueryComment();
  const createAttachment = useCreateBoardQueryAttachment();
  const deleteAttachment = useDeleteBoardQueryAttachment();
  const killSession = useKillAgentSession();
  const { data: machines = [] } = useMachines();

  const [searchParams] = useSearchParams();
  const TAB_VALUES = ['chat', 'chairman', 'agents', 'queries', 'cfo', 'meetings'] as const;
  type BoardTab = typeof TAB_VALUES[number];
  const tabVisible = (t: string) => !hiddenTabs.includes(t);
  const urlTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<BoardTab>(
    TAB_VALUES.includes(urlTab as BoardTab) && tabVisible(urlTab as BoardTab) ? (urlTab as BoardTab) : 'chat'
  );
  const [showChairmanTerminal, setShowChairmanTerminal] = useState(true);
  const [showAddAgent, setShowAddAgent] = useState(false);
  const [agentForm, setAgentForm] = useState({ name: '', provider: 'claude', model: '', role: '', personality: '', cli_command: '', auto_write: false, use_personal_context: false, machine_id: '', agent_type: 'director', tags: '' as string, guardrails: '', strengths: '' });
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [queryText, setQueryText] = useState('');
  const [expandedQueryId, setExpandedQueryId] = useState<string | null>(null);
  const [expandedResponseId, setExpandedResponseId] = useState<string | null>(null);
  const [terminalResponseId, setTerminalResponseId] = useState<string | null>(null);
  const [terminalAgentId, setTerminalAgentId] = useState<string | null>(null);
  // Set to an agent id when the user clicks Restart; consumed on next mount.
  const restartAgentIdRef = useRef<string | null>(null);
  const [commentTexts, setCommentTexts] = useState<Record<string, string>>({});
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [selectedMemoryIds, setSelectedMemoryIds] = useState<string[]>([]);
  const [showMemoryPicker, setShowMemoryPicker] = useState(false);
  const [memorySearch, setMemorySearch] = useState('');
  const { data: memoryOptions = [] } = useAiMemories(memorySearch);
  const chairmanPaneRef = useRef<XtermPaneApi | null>(null);
  const [insertedMemoryId, setInsertedMemoryId] = useState<string | null>(null);

  // Insert a memory into the Chairman terminal as one line the Chairman can act
  // on (it has $MARSHAL_TOKEN and can curl the memory). Single line + no Enter
  // so the user can keep typing their question, then submit themselves.
  function insertMemoryIntoChairman(m: any) {
    const base = `${window.location.origin}/api/fleet/ai-memories?search=${encodeURIComponent(m.title || m.id)}&full=1`;
    const line = `Use AI memory "${m.title || m.id}" (${m.provider}) — fetch it with: curl -s -H "Authorization: Bearer $MARSHAL_TOKEN" "${base}" `;
    chairmanPaneRef.current?.sendInput(line);
    setInsertedMemoryId(m.id);
    setTimeout(() => setInsertedMemoryId((cur) => (cur === m.id ? null : cur)), 1500);
  }

  // Local terminal-server URL is user-configurable in Settings (terminal_url),
  // e.g. to flip ws:// ↔ wss:// when the server runs with TLS. Mirrors the
  // settings-loading pattern in Terminal.tsx / ProjectTerminalTab.tsx, with
  // DEFAULT_TERMINAL_URL as the fallback while loading.
  const [localTerminalUrl, setLocalTerminalUrl] = useState(DEFAULT_TERMINAL_URL);
  useEffect(() => {
    fetch('/api/settings')
      .then(r => r.json())
      .then((settings: any[]) => {
        const setting = Array.isArray(settings) ? settings.find(s => s.key === 'terminal_url') : null;
        if (setting?.value) setLocalTerminalUrl(setting.value);
      })
      .catch(() => { /* keep DEFAULT_TERMINAL_URL fallback */ });
  }, []);

  async function handleCreateAgent(e: React.FormEvent) {
    e.preventDefault();
    if (!agentForm.name.trim()) return;
    const tags = agentForm.tags ? agentForm.tags.split(',').map(t => t.trim()).filter(Boolean) : [];
    await createAgent.mutateAsync({
      ...agentForm,
      auto_write: agentForm.auto_write ? 1 : 0,
      use_personal_context: agentForm.use_personal_context ? 1 : 0,
      machine_id: agentForm.machine_id || null,
      tags,
      guardrails: agentForm.guardrails || null,
      strengths: agentForm.strengths || null,
    });
    setAgentForm({ name: '', provider: 'claude', model: '', role: '', personality: '', cli_command: '', auto_write: false, use_personal_context: false, machine_id: '', agent_type: 'director', tags: '', guardrails: '', strengths: '' });
    setShowAddAgent(false);
  }

  async function handleSubmitQuery(e: React.FormEvent) {
    e.preventDefault();
    if (!queryText.trim()) return;
    // Prepend any selected AI memories as context so the board sees them.
    let finalText = queryText.trim();
    if (selectedMemoryIds.length > 0) {
      const blocks: string[] = [];
      for (const id of selectedMemoryIds) {
        try {
          const m = await api.getAiMemory(id);
          blocks.push(`## ${m.provider} — ${m.title || 'conversation'}\nSource: ${m.url}\n\n${m.content}`);
        } catch { /* skip a memory that failed to load */ }
      }
      if (blocks.length) {
        finalText = `# Attached AI memories (context)\n\n${blocks.join('\n\n---\n\n')}\n\n# Question\n\n${finalText}`;
      }
    }
    const result = await createQuery.mutateAsync(finalText);
    // Upload pending attachments to the new query
    if (pendingFiles.length > 0 && result?.id) {
      for (const file of pendingFiles) {
        const base64 = await fileToBase64(file);
        await createAttachment.mutateAsync({
          queryId: result.id,
          data: { file_name: file.name, mime_type: file.type || 'application/octet-stream', data: base64 },
        });
      }
    }
    setQueryText('');
    setPendingFiles([]);
    setSelectedMemoryIds([]);
    setShowMemoryPicker(false);
  }

  function toggleMemory(id: string) {
    setSelectedMemoryIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }

  async function handleAddComment(queryId: string) {
    const text = commentTexts[queryId]?.trim();
    if (!text) return;
    await createComment.mutateAsync({ queryId, content: text });
    setCommentTexts(prev => ({ ...prev, [queryId]: '' }));
  }

  function handleAttachFiles(files: FileList | null) {
    if (!files) return;
    setPendingFiles(prev => [...prev, ...Array.from(files)]);
  }

  const enabledAgents = agents.filter((a: any) => a.enabled);

  // Build agent map for looking up terminal URLs
  const agentMap = new Map((agents as any[]).map((a: any) => [a.id, a]));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Board of Directors</h1>
          <p className="text-sm text-gray-500 mt-1">
            {enabledAgents.length} active agent{enabledAgents.length !== 1 ? 's' : ''} on the board
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-800">
        <div className="flex gap-1">
          {(['chat', 'meetings', 'chairman', 'queries', 'agents', 'cfo'] as const).filter(tabVisible).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-2 text-sm font-medium capitalize border-b-2 transition-colors ${
                activeTab === tab
                  ? 'border-indigo-500 text-white'
                  : 'border-transparent text-gray-500 hover:text-gray-300'
              }`}
            >
              {tab === 'chat' ? 'Chat' : tab === 'chairman' ? 'Terminal' : tab === 'cfo' ? 'CFO' : tab === 'meetings' ? 'Meetings' : tab}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Tab — clean chat with the Chairman (bridge-served) */}
      {activeTab === 'chat' && <ChairmanChat terminalUrl={localTerminalUrl} />}

      {/* Meetings Tab — weekly board meetings with approvable actionables */}
      {activeTab === 'meetings' && <MeetingsTab initialMeetingId={searchParams.get('meeting')} />}

      {/* Chairman Tab */}
      {activeTab === 'chairman' && tabVisible('chairman') && (
        <div className="space-y-4">
          <div className="flex gap-4 items-start">
            <div className="flex-1 min-w-0 bg-gray-900 border border-indigo-500/30 rounded-lg overflow-hidden">
              <div className="px-4 py-3 flex items-center justify-between border-b border-gray-800 bg-indigo-950/20">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center text-white text-sm font-bold">C</div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">Chairman of the Board</h3>
                    <p className="text-[10px] text-gray-400">
                      Coordinates {enabledAgents.length} agent{enabledAgents.length !== 1 ? 's' : ''} · Ask questions directly
                    </p>
                  </div>
                </div>
              </div>
              <BoardSessionTerminal
                sessionName="chairman"
                terminalUrl={localTerminalUrl}
                label="Chairman · Local"
                height="h-[500px]"
                onApiReady={(api) => { chairmanPaneRef.current = api; }}
              />
            </div>

            {/* AI Memories side panel — search + insert into the Chairman terminal */}
            <div className="w-64 lg:w-72 flex-shrink-0 bg-gray-900 border border-gray-800 rounded-lg overflow-hidden self-stretch flex flex-col max-h-[560px]">
              <div className="px-3 py-2.5 border-b border-gray-800 flex items-center gap-2">
                <span className="text-[11px] font-semibold text-purple-300 uppercase tracking-wider">🧠 AI Memories</span>
              </div>
              <div className="p-2 border-b border-gray-800">
                <input
                  type="text"
                  value={memorySearch}
                  onChange={(e) => setMemorySearch(e.target.value)}
                  placeholder="Search memories…"
                  className="w-full bg-gray-800 rounded px-2.5 py-1.5 text-xs text-white placeholder-gray-600 focus:outline-none focus:ring-1 focus:ring-purple-500"
                />
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                {memoryOptions.length === 0 ? (
                  <p className="text-[11px] text-gray-600 text-center py-6 px-2">
                    No memories. Grab AI chats from the Browser tab or the extension.
                  </p>
                ) : memoryOptions.map((m: any) => (
                  <div key={m.id} className="bg-gray-800/50 border border-gray-700/50 rounded-lg px-2.5 py-2">
                    <p className="text-xs font-medium text-gray-200 line-clamp-2">{m.title || '(untitled)'}</p>
                    <p className="text-[10px] text-gray-500 mt-0.5">{m.provider} · {m.turn_count} turns</p>
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <button
                        onClick={() => insertMemoryIntoChairman(m)}
                        className="px-2 py-0.5 rounded text-[10px] font-medium bg-purple-600/80 hover:bg-purple-500 text-white"
                        title="Insert a reference to this memory into the Chairman terminal"
                      >
                        {insertedMemoryId === m.id ? 'Inserted ✓' : 'Insert'}
                      </button>
                      <a
                        href={m.url}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2 py-0.5 rounded text-[10px] text-gray-400 hover:text-indigo-300 hover:bg-gray-700/50"
                        title="Reopen the original conversation"
                      >
                        Reopen
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="text-xs text-gray-600 px-1">
            Ask the Chairman any question. It will coordinate board agents, collect their responses, and present a consolidated analysis. Use the memories panel to drop saved AI research into the terminal. Queries are also logged in the Queries tab.
          </div>
        </div>
      )}

      {/* CFO Tab */}
      {activeTab === 'cfo' && tabVisible('cfo') && <CFOTab />}

      {/* Queries Tab */}
      {activeTab === 'queries' && (
        <div className="space-y-4">
          <form onSubmit={handleSubmitQuery} className="space-y-2">
            <textarea
              value={queryText}
              onChange={e => setQueryText(e.target.value)}
              placeholder="Ask your board a question..."
              className="w-full bg-gray-800 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y font-mono text-sm"
              rows={3}
              onKeyDown={e => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); handleSubmitQuery(e); }
              }}
            />
            {pendingFiles.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {pendingFiles.map((f, i) => (
                  <span key={i} className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-gray-800 text-xs text-gray-300">
                    {f.name} <span className="text-gray-600">({formatFileSize(f.size)})</span>
                    <button type="button" onClick={() => setPendingFiles(prev => prev.filter((_, j) => j !== i))} className="text-gray-500 hover:text-red-400">&times;</button>
                  </span>
                ))}
              </div>
            )}
            {selectedMemoryIds.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {selectedMemoryIds.map(id => {
                  const m = memoryOptions.find((x: any) => x.id === id);
                  return (
                    <span key={id} className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-purple-500/15 text-xs text-purple-200">
                      🧠 {m ? (m.title || 'memory') : 'memory'}
                      <button type="button" onClick={() => toggleMemory(id)} className="text-purple-300 hover:text-red-400">&times;</button>
                    </span>
                  );
                })}
              </div>
            )}
            {showMemoryPicker && (
              <div className="bg-gray-900 border border-gray-800 rounded-lg p-3 space-y-2">
                <input
                  type="text"
                  value={memorySearch}
                  onChange={e => setMemorySearch(e.target.value)}
                  placeholder="Search AI memories…"
                  className="w-full bg-gray-800 rounded px-3 py-1.5 text-sm text-white placeholder-gray-600 focus:outline-none focus:ring-1 focus:ring-purple-500"
                />
                <div className="max-h-56 overflow-y-auto space-y-1">
                  {memoryOptions.length === 0 ? (
                    <p className="text-xs text-gray-600 py-2 text-center">No memories. Grab some from the Browser tab.</p>
                  ) : memoryOptions.map((m: any) => {
                    const checked = selectedMemoryIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleMemory(m.id)}
                        className={`w-full text-left flex items-start gap-2 px-2 py-1.5 rounded text-xs transition-colors ${checked ? 'bg-purple-500/15' : 'hover:bg-gray-800'}`}
                      >
                        <span className={`mt-0.5 w-3.5 h-3.5 rounded border flex-shrink-0 flex items-center justify-center ${checked ? 'bg-purple-500 border-purple-500' : 'border-gray-600'}`}>
                          {checked && <span className="text-[9px] text-white">✓</span>}
                        </span>
                        <span className="min-w-0">
                          <span className="text-gray-200 font-medium">{m.title || '(untitled)'}</span>
                          <span className="text-gray-500 ml-1">· {m.provider} · {m.turn_count} turns</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-3">
                <span className="text-xs text-gray-600">
                  Cmd+Enter to submit &middot; {enabledAgents.length} agent{enabledAgents.length !== 1 ? 's' : ''}
                </span>
                <label className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-300 cursor-pointer transition-colors">
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                  </svg>
                  Attach
                  <input type="file" multiple className="hidden" onChange={e => handleAttachFiles(e.target.files)} accept=".txt,.md,.pdf,.csv,.json,.docx" />
                </label>
                <button
                  type="button"
                  onClick={() => setShowMemoryPicker(v => !v)}
                  className={`flex items-center gap-1 text-xs transition-colors ${showMemoryPicker || selectedMemoryIds.length ? 'text-purple-300' : 'text-gray-500 hover:text-gray-300'}`}
                >
                  🧠 Memories{selectedMemoryIds.length ? ` (${selectedMemoryIds.length})` : ''}
                </button>
              </div>
              <button
                type="submit"
                disabled={createQuery.isPending || !queryText.trim() || enabledAgents.length === 0}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
              >
                {createQuery.isPending ? 'Distributing...' : 'Ask the Board'}
              </button>
            </div>
          </form>

          {enabledAgents.length === 0 && (
            <div className="text-center py-8 bg-gray-900 rounded-lg border border-gray-800">
              <p className="text-gray-400 text-sm">No agents configured. Add agents in the Agents tab first.</p>
            </div>
          )}

          {queriesLoading ? (
            <div className="text-gray-500 text-sm">Loading queries...</div>
          ) : queries.length === 0 ? (
            <div className="text-center py-12 text-gray-600 text-sm">No queries yet. Ask your board a question above.</div>
          ) : (
            <div className="space-y-3">
              {queries.map((query: any) => {
                const isExpanded = expandedQueryId === query.id;
                const responses = query.responses || [];
                const completed = responses.filter((r: any) => r.status === 'completed').length;
                const total = responses.length;
                const statusBadge = STATUS_COLORS[query.status] || STATUS_COLORS.pending;

                return (
                  <div key={query.id} className="bg-gray-900 border border-gray-800 rounded-lg overflow-hidden">
                    <div
                      className="px-4 py-3 flex items-start gap-3 cursor-pointer hover:bg-gray-800/50 transition-colors"
                      onClick={() => setExpandedQueryId(isExpanded ? null : query.id)}
                    >
                      <span className="text-gray-500 text-sm mt-0.5">{isExpanded ? '\u25BC' : '\u25B6'}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-300 line-clamp-2">{query.query_text}</p>
                        <div className="flex items-center gap-2 mt-1">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] ${statusBadge.bg} ${statusBadge.text}`}>
                            {query.status}
                          </span>
                          <span className="text-[10px] text-gray-600">{completed}/{total} responses</span>
                          <span className="text-[10px] text-gray-600">{new Date(query.created_at).toLocaleString()}</span>
                        </div>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-gray-800">
                        {(() => {
                          if (!query.routing_info) return null;
                          try {
                            const routing = JSON.parse(query.routing_info);
                            return (
                              <div className="px-4 py-2 bg-gray-800/30 border-b border-gray-800 text-[11px] text-gray-500">
                                <span className="text-gray-400 font-semibold uppercase tracking-wider text-[10px] mr-2">
                                  Routing: {routing.mode}
                                </span>
                                {routing.selected?.length > 0 && <span>{routing.selected.join(', ')}</span>}
                                {routing.rationale && <span className="block mt-0.5 italic">{routing.rationale}</span>}
                              </div>
                            );
                          } catch { return null; }
                        })()}
                        {query.consolidated_analysis && (
                          <div className="px-4 py-3 bg-indigo-950/20 border-b border-gray-800">
                            <div className="text-[10px] text-indigo-400 uppercase tracking-wider mb-2 font-semibold">Chairman's Analysis</div>
                            <div className="prose-sm">
                              <MarkdownPreview content={query.consolidated_analysis} />
                            </div>
                          </div>
                        )}

                        {responses.length === 0 ? (
                          <div className="px-4 py-6 text-center text-gray-600 text-sm">No responses yet</div>
                        ) : (
                          <div className="divide-y divide-gray-800/50">
                            {responses.map((resp: any) => {
                              const respExpanded = expandedResponseId === resp.id;
                              const respStatus = STATUS_COLORS[resp.status] || STATUS_COLORS.pending;
                              const providerColor = PROVIDER_COLORS[resp.agent_provider] || 'text-gray-400';
                              const showTerminal = terminalResponseId === resp.id;
                              const agent = agentMap.get(resp.agent_id);
                              // Per-query session name: lp-board-{queryId6}-{agentId6}
                              const querySessionName = `lp-board-${query.id.substring(0, 6)}-${resp.agent_id.substring(0, 6)}`;
                              const agentTerminalUrl = agent?.machine_terminal_url || localTerminalUrl;

                              return (
                                <div key={resp.id} className="px-4 py-3">
                                  <div
                                    className="flex items-center gap-3 cursor-pointer"
                                    onClick={() => setExpandedResponseId(respExpanded ? null : resp.id)}
                                  >
                                    <span className="text-gray-600 text-[10px]">{respExpanded ? '\u25BC' : '\u25B6'}</span>
                                    <div className="flex items-center gap-2 flex-1 min-w-0">
                                      <span className={`text-sm font-medium ${providerColor}`}>{resp.agent_name}</span>
                                      {resp.agent_role && <span className="text-[10px] text-gray-500">({resp.agent_role})</span>}
                                      <span className={`px-1.5 py-0.5 rounded text-[10px] ${respStatus.bg} ${respStatus.text}`}>{resp.status}</span>
                                      {resp.duration_seconds && <span className="text-[10px] text-gray-600">{resp.duration_seconds}s</span>}
                                    </div>
                                    {resp.status === 'running' && (
                                      <button
                                        onClick={(e) => { e.stopPropagation(); setTerminalResponseId(showTerminal ? null : resp.id); }}
                                        className={`px-2 py-1 rounded text-xs transition-colors ${showTerminal ? 'text-indigo-400 bg-indigo-500/10' : 'text-gray-400 hover:text-white'}`}
                                        title="Watch agent"
                                      >
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                          <path strokeLinecap="round" strokeLinejoin="round" d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                        </svg>
                                      </button>
                                    )}
                                  </div>

                                  {respExpanded && resp.content && (
                                    <div className="mt-3 ml-6 bg-gray-950/50 rounded-lg p-4 border border-gray-800/50">
                                      <div className="prose-sm"><MarkdownPreview content={resp.content} /></div>
                                    </div>
                                  )}
                                  {respExpanded && resp.error_info && (
                                    <div className="mt-3 ml-6 bg-red-950/20 rounded-lg p-3 border border-red-500/20">
                                      <p className="text-xs text-red-400">{resp.error_info}</p>
                                    </div>
                                  )}
                                  {respExpanded && !resp.content && !resp.error_info && resp.status === 'running' && (
                                    <div className="mt-3 ml-6 text-xs text-gray-500">Agent is working...</div>
                                  )}

                                  {showTerminal && resp.status === 'running' && (
                                    <div className="mt-3 ml-6">
                                      <BoardSessionTerminal
                                        sessionName={querySessionName}
                                        terminalUrl={agentTerminalUrl}
                                        label={`${resp.agent_name} · ${agent?.machine_name || 'Local'}`}
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Attachments */}
                        {(query.attachments?.length > 0) && (
                          <div className="px-4 py-3 border-t border-gray-800 bg-gray-950/30">
                            <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-2 font-semibold">Attachments</div>
                            <div className="space-y-1">
                              {query.attachments.map((att: any) => (
                                <div key={att.id} className="flex items-center gap-2 text-xs">
                                  <svg className="w-3.5 h-3.5 text-gray-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                  </svg>
                                  <span className="text-gray-300">{att.file_name}</span>
                                  <span className="text-gray-600">({formatFileSize(att.file_size || 0)})</span>
                                  <a
                                    href={`/api/board/attachments/${att.id}/raw`}
                                    download={att.file_name}
                                    className="text-indigo-400 hover:text-indigo-300 transition-colors"
                                    onClick={e => e.stopPropagation()}
                                  >
                                    download
                                  </a>
                                  <button
                                    onClick={(e) => { e.stopPropagation(); if (confirm('Delete this attachment?')) deleteAttachment.mutate(att.id); }}
                                    className="text-gray-600 hover:text-red-400 transition-colors"
                                  >
                                    &times;
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Comments */}
                        {(query.status === 'completed' || query.status === 'comment_pending' || (query.comments?.length > 0)) && (
                          <div className="px-4 py-3 border-t border-gray-800 bg-gray-950/30">
                            <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-2 font-semibold">
                              Comments {query.comments?.length > 0 && `(${query.comments.length})`}
                            </div>

                            {query.comments?.length > 0 && (
                              <div className="space-y-2 mb-3">
                                {query.comments.map((comment: any) => {
                                  const actionBadge = CHAIRMAN_ACTION_BADGES[comment.chairman_action];
                                  return (
                                    <div key={comment.id} className="flex items-start gap-2">
                                      <span className={`px-1.5 py-0.5 rounded text-[10px] flex-shrink-0 mt-0.5 ${
                                        comment.author === 'chairman'
                                          ? 'bg-indigo-500/20 text-indigo-400'
                                          : 'bg-blue-500/20 text-blue-400'
                                      }`}>
                                        {comment.author === 'chairman' ? 'Chairman' : 'CEO'}
                                      </span>
                                      <div className="flex-1 min-w-0">
                                        <p className="text-xs text-gray-300 whitespace-pre-wrap">{comment.content}</p>
                                        <div className="flex items-center gap-2 mt-0.5">
                                          <span className="text-[10px] text-gray-600">{timeAgo(comment.created_at)}</span>
                                          {actionBadge && (
                                            <span className={`px-1.5 py-0.5 rounded text-[10px] ${actionBadge.bg} ${actionBadge.text}`}>
                                              {actionBadge.label}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            <div className="flex gap-2">
                              <input
                                type="text"
                                value={commentTexts[query.id] || ''}
                                onChange={e => setCommentTexts(prev => ({ ...prev, [query.id]: e.target.value }))}
                                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleAddComment(query.id); } }}
                                placeholder="Add a comment for the Chairman..."
                                className="flex-1 bg-gray-800 rounded px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                              />
                              <button
                                onClick={() => handleAddComment(query.id)}
                                disabled={createComment.isPending || !commentTexts[query.id]?.trim()}
                                className="px-3 py-1.5 rounded text-xs bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-50"
                              >
                                Send
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Agents Tab */}
      {activeTab === 'agents' && (
        <div className="space-y-4">
          <div className="flex justify-end gap-2">
            <button
              onClick={async () => {
                const targets = (agents as any[]).filter(a => a.use_personal_context !== 1);
                if (targets.length === 0) {
                  alert('All agents already have CEO context enabled.');
                  return;
                }
                if (!confirm(`Enable CEO context (inject your pinned personal facts) for ${targets.length} agent${targets.length === 1 ? '' : 's'}?`)) return;
                await Promise.all(targets.map(a => updateAgent.mutateAsync({ id: a.id, use_personal_context: 1 })));
              }}
              disabled={updateAgent.isPending}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-800 hover:bg-gray-700 text-gray-300 border border-indigo-500/30 transition-colors disabled:opacity-50"
              title="Turn on 'Inject CEO context' for every agent on the board"
            >
              Enable CEO context for all
            </button>
            <button
              onClick={() => setShowAddAgent(!showAddAgent)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
            >
              + Add Agent
            </button>
          </div>

          {showAddAgent && (
            <form onSubmit={handleCreateAgent} className="bg-gray-900 border border-gray-800 rounded-lg p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Name</label>
                  <input value={agentForm.name} onChange={e => setAgentForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Legal Advisor" className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500" required />
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Provider</label>
                  <select value={agentForm.provider} onChange={e => setAgentForm(f => ({ ...f, provider: e.target.value }))} className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                    {PROVIDERS.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Model (optional)</label>
                  <input value={agentForm.model} onChange={e => setAgentForm(f => ({ ...f, model: e.target.value }))} placeholder="e.g. claude-sonnet-4-5-20250514" className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Role</label>
                  <input value={agentForm.role} onChange={e => setAgentForm(f => ({ ...f, role: e.target.value }))} placeholder="e.g. Senior Solicitor" className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </div>
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Personality / Expertise (optional)</label>
                <textarea value={agentForm.personality} onChange={e => setAgentForm(f => ({ ...f, personality: e.target.value }))} placeholder="Describe the agent's expertise, communication style, areas of focus..." className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y" rows={3} />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Type</label>
                  <select value={agentForm.agent_type} onChange={e => setAgentForm(f => ({ ...f, agent_type: e.target.value }))} className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                    <option value="director">Director (board member)</option>
                    <option value="worker">Worker (task executor)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Machine</label>
                  <select value={agentForm.machine_id} onChange={e => setAgentForm(f => ({ ...f, machine_id: e.target.value }))} className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                    <option value="">Local (MacBook Pro)</option>
                    {(machines as any[]).map((m: any) => <option key={m.id} value={m.id}>{m.display_name || m.hostname}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Tags (comma-separated)</label>
                  <input value={agentForm.tags} onChange={e => setAgentForm(f => ({ ...f, tags: e.target.value }))} placeholder="legal, finance, research" className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </div>
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Strengths (for task routing recommendations)</label>
                <input value={agentForm.strengths} onChange={e => setAgentForm(f => ({ ...f, strengths: e.target.value }))} placeholder="e.g. Complex multi-file refactors, deep dependency reasoning" className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Guardrails (rules this agent must follow, in addition to global settings)</label>
                <textarea value={agentForm.guardrails} onChange={e => setAgentForm(f => ({ ...f, guardrails: e.target.value }))} placeholder="e.g. Never modify production configs. Always create tests for new features." className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y" rows={2} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">CLI Command Override (optional)</label>
                  <input value={agentForm.cli_command} onChange={e => setAgentForm(f => ({ ...f, cli_command: e.target.value }))} placeholder="Custom CLI command" className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </div>
                <div className="flex flex-col items-start gap-2 pb-1">
                  <label className="flex items-center gap-2 text-sm text-gray-400 cursor-pointer">
                    <input type="checkbox" checked={agentForm.auto_write} onChange={e => setAgentForm(f => ({ ...f, auto_write: e.target.checked }))} className="rounded border-gray-600 bg-gray-800 text-indigo-500 focus:ring-indigo-500" />
                    Auto-write
                  </label>
                  <label className="flex items-center gap-2 text-sm text-gray-400 cursor-pointer" title="Inject your pinned personal facts (identity, vision, guardrails) into this agent's prompt">
                    <input type="checkbox" checked={agentForm.use_personal_context} onChange={e => setAgentForm(f => ({ ...f, use_personal_context: e.target.checked }))} className="rounded border-gray-600 bg-gray-800 text-indigo-500 focus:ring-indigo-500" />
                    Inject CEO context
                  </label>
                </div>
              </div>
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setShowAddAgent(false)} className="px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-white transition-colors">Cancel</button>
                <button type="submit" disabled={createAgent.isPending} className="px-4 py-1.5 rounded-lg text-sm bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors disabled:opacity-50">
                  {createAgent.isPending ? 'Creating...' : 'Create Agent'}
                </button>
              </div>
            </form>
          )}

          {agentsLoading ? (
            <div className="text-gray-500 text-sm">Loading agents...</div>
          ) : agents.length === 0 ? (
            <div className="text-center py-12 text-gray-600 text-sm">No board agents yet. Add one above.</div>
          ) : (
            <div className="space-y-2">
              {agents.map((agent: any) => {
                const providerColor = PROVIDER_COLORS[agent.provider] || 'text-gray-400';
                const isEditing = editingAgentId === agent.id;

                return (
                  <div key={agent.id} className={`bg-gray-900 border rounded-lg overflow-hidden transition-opacity ${agent.enabled ? 'border-gray-800' : 'border-gray-800/50 opacity-50'}`}>
                    <div className="px-4 py-3 flex items-center gap-3">
                      <button
                        onClick={() => {
                          const willDisable = agent.enabled;
                          updateAgent.mutate({ id: agent.id, enabled: !agent.enabled });
                          if (willDisable) killSession.mutate(agent.id);
                        }}
                        className={`relative w-8 h-4 rounded-full transition-colors flex-shrink-0 ${agent.enabled ? 'bg-indigo-600' : 'bg-gray-700'}`}
                      >
                        <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${agent.enabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                      </button>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-white">{agent.name}</span>
                          {agent.is_chairman === 1 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 font-semibold">Chairman</span>
                          )}
                          {agent.use_personal_context === 1 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300" title="This agent receives your pinned personal facts in every prompt">CEO ctx</span>
                          )}
                          <span className={`text-[10px] px-1.5 py-0.5 rounded ${agent.agent_type === 'worker' ? 'bg-cyan-500/20 text-cyan-400' : 'bg-purple-500/20 text-purple-300'}`}>
                            {agent.agent_type || 'director'}
                          </span>
                          <span className={`text-[10px] font-mono ${providerColor}`}>{agent.provider}</span>
                          {agent.model && <span className="text-[10px] text-gray-600 font-mono">{agent.model}</span>}
                          {agent.role && <span className="text-[10px] text-gray-500">({agent.role})</span>}
                          <span className="text-[10px] text-gray-600">{agent.machine_name || 'Local'}</span>
                          <AgentHealthBadge agent={agent} />
                          {(() => { try { const tags = JSON.parse(agent.tags || '[]'); return tags.map((t: string) => <span key={t} className="text-[10px] px-1 py-0.5 rounded bg-gray-700 text-gray-400">{t}</span>); } catch { return null; } })()}
                        </div>
                        {agent.health_detail && ['degraded', 'failing', 'offline'].includes(agent.health_status) && (
                          <p className="text-[10px] text-amber-500/80 mt-0.5 truncate">{agent.health_detail}</p>
                        )}
                        {agent.personality && <p className="text-[11px] text-gray-500 mt-0.5 truncate">{agent.personality}</p>}
                        {agent.strengths && <p className="text-[10px] text-gray-600 mt-0.5 truncate">{agent.strengths}</p>}
                      </div>
                      <div className="flex items-center gap-1">
                        {agent.is_chairman !== 1 && agent.enabled && (
                          <button
                            onClick={() => updateAgent.mutate({ id: agent.id, is_chairman: true })}
                            className="px-2 py-1 rounded text-[10px] text-gray-500 hover:text-amber-400 transition-colors"
                            title="Make chairman"
                          >
                            Crown
                          </button>
                        )}
                        {agent.enabled && (
                          <button
                            onClick={() => setTerminalAgentId(terminalAgentId === agent.id ? null : agent.id)}
                            className={`p-1 rounded transition-colors ${terminalAgentId === agent.id ? 'text-indigo-400 bg-indigo-500/10' : 'text-gray-500 hover:text-white'}`}
                            title="Open terminal"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
                          </button>
                        )}
                        <button
                          onClick={() => {
                            if (isEditing) { setEditingAgentId(null); }
                            else {
                              setEditingAgentId(agent.id);
                              const tags = (() => { try { return JSON.parse(agent.tags || '[]').join(', '); } catch { return ''; } })();
                              setAgentForm({ name: agent.name, provider: agent.provider, model: agent.model || '', role: agent.role || '', personality: agent.personality || '', cli_command: agent.cli_command || '', auto_write: agent.auto_write === 1, use_personal_context: agent.use_personal_context === 1, machine_id: agent.machine_id || '', agent_type: agent.agent_type || 'director', tags, guardrails: agent.guardrails || '', strengths: agent.strengths || '' });
                            }
                          }}
                          className="px-2 py-1 rounded text-xs text-gray-400 hover:text-white transition-colors"
                        >{isEditing ? 'Cancel' : 'Edit'}</button>
                        <button
                          onClick={() => { if (confirm(`Delete agent "${agent.name}"?`)) deleteAgent.mutate(agent.id); }}
                          className="p-1 rounded text-gray-600 hover:text-red-400 transition-colors"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="border-t border-gray-800 px-4 py-3 bg-gray-950/50 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">Name</label>
                            <input value={agentForm.name} onChange={e => setAgentForm(f => ({ ...f, name: e.target.value }))} className="w-full bg-gray-800 rounded px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-indigo-500" />
                          </div>
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">Provider</label>
                            <select value={agentForm.provider} onChange={e => setAgentForm(f => ({ ...f, provider: e.target.value }))} className="w-full bg-gray-800 rounded px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-indigo-500">
                              {PROVIDERS.map(p => <option key={p} value={p}>{p}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">Model</label>
                            <input value={agentForm.model} onChange={e => setAgentForm(f => ({ ...f, model: e.target.value }))} className="w-full bg-gray-800 rounded px-3 py-1.5 text-sm text-gray-300 focus:outline-none focus:ring-1 focus:ring-indigo-500" />
                          </div>
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">Role</label>
                            <input value={agentForm.role} onChange={e => setAgentForm(f => ({ ...f, role: e.target.value }))} className="w-full bg-gray-800 rounded px-3 py-1.5 text-sm text-gray-300 focus:outline-none focus:ring-1 focus:ring-indigo-500" />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-gray-500 mb-1">Personality</label>
                          <textarea value={agentForm.personality} onChange={e => setAgentForm(f => ({ ...f, personality: e.target.value }))} className="w-full bg-gray-800 rounded px-3 py-1.5 text-sm text-gray-300 focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-y" rows={3} />
                        </div>
                        <div className="grid grid-cols-3 gap-3">
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">Type</label>
                            <select value={agentForm.agent_type} onChange={e => setAgentForm(f => ({ ...f, agent_type: e.target.value }))} className="w-full bg-gray-800 rounded px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-indigo-500">
                              <option value="director">Director</option>
                              <option value="worker">Worker</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">Machine</label>
                            <select value={agentForm.machine_id} onChange={e => setAgentForm(f => ({ ...f, machine_id: e.target.value }))} className="w-full bg-gray-800 rounded px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-indigo-500">
                              <option value="">Local (MacBook Pro)</option>
                              {(machines as any[]).map((m: any) => <option key={m.id} value={m.id}>{m.display_name || m.hostname}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">Tags</label>
                            <input value={agentForm.tags} onChange={e => setAgentForm(f => ({ ...f, tags: e.target.value }))} placeholder="legal, finance" className="w-full bg-gray-800 rounded px-3 py-1.5 text-sm text-gray-300 focus:outline-none focus:ring-1 focus:ring-indigo-500" />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-gray-500 mb-1">Strengths</label>
                          <input value={agentForm.strengths} onChange={e => setAgentForm(f => ({ ...f, strengths: e.target.value }))} className="w-full bg-gray-800 rounded px-3 py-1.5 text-sm text-gray-300 focus:outline-none focus:ring-1 focus:ring-indigo-500" />
                        </div>
                        <div>
                          <label className="block text-xs text-gray-500 mb-1">Guardrails</label>
                          <textarea value={agentForm.guardrails} onChange={e => setAgentForm(f => ({ ...f, guardrails: e.target.value }))} className="w-full bg-gray-800 rounded px-3 py-1.5 text-sm text-gray-300 focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-y" rows={2} />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">CLI Command Override</label>
                            <input value={agentForm.cli_command} onChange={e => setAgentForm(f => ({ ...f, cli_command: e.target.value }))} className="w-full bg-gray-800 rounded px-3 py-1.5 text-sm text-gray-300 font-mono focus:outline-none focus:ring-1 focus:ring-indigo-500" />
                          </div>
                          <div className="flex flex-col items-start gap-2 pb-1">
                            <label className="flex items-center gap-2 text-sm text-gray-400 cursor-pointer">
                              <input type="checkbox" checked={agentForm.auto_write} onChange={e => setAgentForm(f => ({ ...f, auto_write: e.target.checked }))} className="rounded border-gray-600 bg-gray-800" />
                              Auto-write
                            </label>
                            <label className="flex items-center gap-2 text-sm text-gray-400 cursor-pointer" title="Inject your pinned personal facts into this agent's prompt">
                              <input type="checkbox" checked={agentForm.use_personal_context} onChange={e => setAgentForm(f => ({ ...f, use_personal_context: e.target.checked }))} className="rounded border-gray-600 bg-gray-800" />
                              Inject CEO context
                            </label>
                          </div>
                        </div>
                        <div className="flex justify-end">
                          <button
                            onClick={() => {
                              const tags = agentForm.tags ? agentForm.tags.split(',').map(t => t.trim()).filter(Boolean) : [];
                              updateAgent.mutate({ id: agent.id, ...agentForm, auto_write: agentForm.auto_write ? 1 : 0, use_personal_context: agentForm.use_personal_context ? 1 : 0, machine_id: agentForm.machine_id || null, tags, guardrails: agentForm.guardrails || null, strengths: agentForm.strengths || null });
                              setEditingAgentId(null);
                            }}
                            className="px-3 py-1.5 rounded text-xs bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
                          >Save</button>
                        </div>
                      </div>
                    )}

                    {terminalAgentId === agent.id && (() => {
                      // The chairman has ONE canonical interactive session, `lp-board-chairman`,
                      // created and launched by the board.ts orchestrator (with persona/CEO context
                      // injected). The Chairman tab attaches to it via sessionName="chairman". Opening
                      // the chairman agent's terminal here must attach to that SAME tmux instance —
                      // not spawn a duplicate board-agent process — so both entry points share one
                      // chat. Hence: shared session name, no launcher cliCommand, local terminal URL
                      // (the orchestrator runs locally), exactly mirroring the Chairman tab.
                      const isChairman = agent.is_chairman === 1;
                      const autoWrite = agent.auto_write === 1 ? 1 : 0;
                      const fullCmd = `${BOARD_AGENT_LAUNCHER} --agent-id ${agent.id} --auto-write ${autoWrite}`;
                      const shouldKill = restartAgentIdRef.current === agent.id;
                      restartAgentIdRef.current = null;
                      return (
                        <div className="border-t border-gray-800 px-4 py-3">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-[10px] text-gray-600 font-mono truncate">
                              {isChairman ? 'Shared Chairman session · lp-board-chairman (managed by board daemon)' : fullCmd}
                            </span>
                            {!isChairman && (
                              <button
                                onClick={() => {
                                  restartAgentIdRef.current = agent.id;
                                  setTerminalAgentId(null);
                                  setTimeout(() => setTerminalAgentId(agent.id), 100);
                                }}
                                className="text-[10px] text-gray-500 hover:text-amber-400 transition-colors"
                                title="Kill session and restart"
                              >Restart</button>
                            )}
                          </div>
                          <BoardSessionTerminal
                            sessionName={isChairman ? 'chairman' : `board-agent-${agent.id.substring(0, 8)}`}
                            terminalUrl={isChairman ? localTerminalUrl : (agent.machine_terminal_url || localTerminalUrl)}
                            label={isChairman ? `${agent.name} · Chairman · Local` : `${agent.name} · ${agent.machine_name || 'Local'}`}
                            cliCommand={isChairman ? undefined : fullCmd}
                            cwd="/tmp"
                            killExisting={isChairman ? false : shouldKill}
                          />
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

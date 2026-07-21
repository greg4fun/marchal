import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useScanAll, useScannerHealth, useDiscover, useImportProject, useDashboard, useModelPricing, useUpdateModelPricing, useMachines, useCreateMachine, useUpdateMachine, useDeleteMachine } from '../../hooks/useProjects';
import { clearTerminalUrlCache } from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import { PersonalProfile } from './PersonalProfile';
import { ProfilePage } from './ProfilePage';
import { ImprovementBook } from './ImprovementBook';

// Unified settings page: System (superuser platform config), Personal
// (personal facts for the coach), Improvement Book (doctor-agent findings),
// Account (name/password). Section is driven by ?section= so old routes
// (/settings/me, /profile) can redirect here.
const SETTINGS_SECTIONS: { key: string; label: string; description: string; superuserOnly?: boolean }[] = [
  { key: 'system', label: 'System', description: 'Platform configuration', superuserOnly: true },
  { key: 'personal', label: 'Personal', description: 'Facts for the AI coach', superuserOnly: true },
  { key: 'book', label: 'Improvement Book', description: 'What the doctor learned', superuserOnly: true },
  { key: 'account', label: 'Account', description: 'Name & password' },
];

export function Settings() {
  const { isSuperuser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const sections = SETTINGS_SECTIONS.filter(s => !s.superuserOnly || isSuperuser);
  const fallback = isSuperuser ? 'system' : 'account';
  const requested = searchParams.get('section') || fallback;
  // Members asking for a superuser-only section fall back to Account.
  const section = sections.some(s => s.key === requested) ? requested : fallback;

  return (
    <div className="max-w-5xl mx-auto">
      <h1 className="text-2xl font-bold text-white mb-6">Settings</h1>
      <div className="flex flex-col md:flex-row gap-6 md:gap-8">
        {/* Mobile: top segmented control · Desktop: left rail */}
        <aside className="md:w-44 shrink-0">
          <div className="flex md:flex-col gap-1 bg-gray-900 md:bg-transparent border border-gray-800 md:border-0 rounded-lg md:rounded-none p-1 md:p-0 md:sticky md:top-20">
            {sections.map(s => (
              <button
                key={s.key}
                onClick={() => setSearchParams({ section: s.key }, { replace: true })}
                className={`flex-1 md:flex-none text-center md:text-left px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  section === s.key
                    ? 'bg-gray-800 text-white'
                    : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800/50'
                }`}
              >
                <span className="block">{s.label}</span>
                <span className="hidden md:block text-[11px] font-normal text-gray-600">{s.description}</span>
              </button>
            ))}
          </div>
        </aside>
        <div className="flex-1 min-w-0">
          {section === 'system' && isSuperuser && <SystemSettings />}
          {section === 'personal' && isSuperuser && <PersonalProfile />}
          {section === 'book' && isSuperuser && <ImprovementBook />}
          {section === 'account' && <ProfilePage />}
        </div>
      </div>
    </div>
  );
}

// ── System section (superuser platform configuration) ──────────────────────
function SystemSettings() {
  const [anthropicKey, setAnthropicKey] = useState('');
  const [githubToken, setGithubToken] = useState('');
  const [projectsRoot, setProjectsRoot] = useState('');
  const [commandSystemPrompt, setCommandSystemPrompt] = useState('');
  const [commandUserPrompt, setCommandUserPrompt] = useState('');
  const [terminalUrl, setTerminalUrl] = useState('');
  const [ideationApiUrl, setIdeationApiUrl] = useState('');
  const [ideationToken, setIdeationToken] = useState('');
  // Secret fields are never sent to the browser (the API redacts them). These
  // flags reflect whether a value is already stored so we can show "configured"
  // and avoid overwriting the stored secret with an empty string on save.
  const [anthropicKeySet, setAnthropicKeySet] = useState(false);
  const [githubTokenSet, setGithubTokenSet] = useState(false);
  const [ideationTokenSet, setIdeationTokenSet] = useState(false);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);

  const scannerHealth = useScannerHealth();
  const scanAll = useScanAll();
  const discover = useDiscover();
  const importProject = useImportProject();
  const { data: dashboardData } = useDashboard();
  const { data: modelPricing } = useModelPricing();
  const updateModelPricing = useUpdateModelPricing();
  const [pricingEdits, setPricingEdits] = useState<Record<string, { input: string; output: string }>>({});

  const scannerOnline = !!scannerHealth.data;

  useEffect(() => {
    loadSettings();
  }, []);

  async function loadSettings() {
    try {
      const res = await fetch('/api/settings');
      if (res.ok) {
        const settings = await res.json();
        const anthropicSetting = settings.find((s: any) => s.key === 'anthropic_api_key');
        const tokenSetting = settings.find((s: any) => s.key === 'github_token');
        const rootSetting = settings.find((s: any) => s.key === 'projects_root');
        const cmdSystem = settings.find((s: any) => s.key === 'command_system_prompt');
        const cmdUser = settings.find((s: any) => s.key === 'command_user_prompt');
        const termUrl = settings.find((s: any) => s.key === 'terminal_url');
        const ideaUrl = settings.find((s: any) => s.key === 'ideation_api_url');
        const ideaToken = settings.find((s: any) => s.key === 'ideation_import_token');
        // Secret values arrive redacted ('' with is_set); don't populate the
        // input from them, just record whether one is stored.
        setAnthropicKeySet(!!anthropicSetting?.is_set);
        setGithubTokenSet(!!tokenSetting?.is_set);
        setIdeationTokenSet(!!ideaToken?.is_set);
        if (rootSetting) setProjectsRoot(rootSetting.value);
        if (cmdSystem) setCommandSystemPrompt(cmdSystem.value);
        if (cmdUser) setCommandUserPrompt(cmdUser.value);
        if (termUrl) setTerminalUrl(termUrl.value);
        if (ideaUrl) setIdeationApiUrl(ideaUrl.value);
        if (ideaToken) setIdeationToken(ideaToken.value);
      }
    } catch {
      // Settings may not exist yet
    }
    setLoading(false);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const saves = [];
    // Secrets are redacted on read, so the field is empty unless the user typed a
    // new value. Only PUT when non-empty to avoid clobbering the stored secret.
    if (anthropicKey) {
      saves.push(fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'anthropic_api_key', value: anthropicKey }),
      }));
      setAnthropicKeySet(true);
    }
    if (githubToken) {
      saves.push(fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'github_token', value: githubToken }),
      }));
      setGithubTokenSet(true);
    }
    saves.push(fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'projects_root', value: projectsRoot }),
    }));
    if (commandSystemPrompt) {
      saves.push(fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'command_system_prompt', value: commandSystemPrompt }),
      }));
    }
    if (commandUserPrompt) {
      saves.push(fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'command_user_prompt', value: commandUserPrompt }),
      }));
    }
    saves.push(fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'terminal_url', value: terminalUrl }),
    }));
    saves.push(fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'ideation_api_url', value: ideationApiUrl }),
    }));
    if (ideationToken) {
      saves.push(fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'ideation_import_token', value: ideationToken }),
      }));
      setIdeationTokenSet(true);
    }
    await Promise.all(saves);
    clearTerminalUrlCache();
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  function handleDiscover() {
    if (!projectsRoot.trim()) return;
    discover.mutate(projectsRoot.trim());
  }

  function handleImport(dirName: string) {
    importProject.mutate({ root: projectsRoot.trim(), dirName });
  }

  if (loading) {
    return <div className="flex items-center justify-center h-64 text-gray-500">Loading...</div>;
  }

  return (
    <div className="max-w-2xl space-y-8">
      {/* AI Spend */}
      <Link
        to="/spend"
        className="block bg-gray-900 rounded-xl border border-gray-800 hover:border-indigo-500/50 p-6 transition-colors group"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white group-hover:text-indigo-300 transition-colors">
              AI Spend →
            </h2>
            <p className="text-sm text-gray-500 mt-1">
              Monthly AI cost breakdown by feature, project, and model.
            </p>
          </div>
          <span className="text-gray-600 group-hover:text-indigo-400 transition-colors text-xl">→</span>
        </div>
      </Link>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Local Scanner */}
        <section className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">Local Project Scanner</h2>
            <span className={`text-xs px-2 py-1 rounded ${
              scannerOnline
                ? 'text-green-500 bg-green-500/10'
                : 'text-red-400 bg-red-500/10'
            }`}>
              {scannerOnline ? 'Online' : 'Offline'}
            </span>
          </div>

          {!scannerOnline && (
            <div className="bg-yellow-500/10 border border-yellow-500/20 rounded-lg p-3">
              <p className="text-sm text-yellow-400">
                Local server is not running. Start it with:
              </p>
              <code className="block mt-1 text-xs text-yellow-300 font-mono bg-gray-800 rounded px-2 py-1">
                npm run dev:terminal
              </code>
            </div>
          )}

          <div>
            <label className="block text-sm text-gray-400 mb-1">Projects Root Directory</label>
            <p className="text-xs text-gray-600 mb-2">
              Parent directory containing your project folders. The scanner will look for markdown spec files in each subdirectory.
            </p>
            <input
              value={projectsRoot}
              onChange={(e) => setProjectsRoot(e.target.value)}
              placeholder="/Users/you/projects"
              className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono text-sm"
            />
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => scanAll.mutate()}
              disabled={!scannerOnline || scanAll.isPending}
              className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm transition-colors disabled:opacity-50"
            >
              {scanAll.isPending ? 'Scanning...' : 'Scan All Projects'}
            </button>
            <button
              type="button"
              onClick={handleDiscover}
              disabled={!scannerOnline || discover.isPending || !projectsRoot.trim()}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm transition-colors disabled:opacity-50"
            >
              {discover.isPending ? 'Discovering...' : 'Discover New Projects'}
            </button>
          </div>

          {scanAll.isSuccess && scanAll.data && (
            <p className="text-xs text-green-400">
              Scanned {scanAll.data.scanned} projects
            </p>
          )}

          {/* Discovery results */}
          {discover.isSuccess && discover.data?.discovered && (() => {
            const existingProjects = dashboardData?.projects || [];
            const existingSlugs = new Set(existingProjects.map((p: any) => p.slug));
            const existingDirs = new Set(existingProjects.map((p: any) => p.local_directory).filter(Boolean));
            return (
            <div className="space-y-2 mt-4">
              <h3 className="text-sm font-medium text-gray-300">
                Discovered ({discover.data.discovered.length} directories with .md files)
              </h3>
              {discover.data.discovered.length === 0 && (
                <p className="text-xs text-gray-500">No project directories with markdown files found.</p>
              )}
              {discover.data.discovered.map((d: any) => {
                const alreadyExists = existingSlugs.has(d.slug) || existingDirs.has(d.local_directory);
                return (
                <div
                  key={d.slug}
                  className="flex items-center justify-between bg-gray-800 rounded-lg p-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm text-white font-medium">{d.name}</p>
                    <p className="text-xs text-gray-500 font-mono truncate">{d.local_directory}</p>
                    <p className="text-xs text-gray-600">
                      {d.md_files} markdown file{d.md_files !== 1 ? 's' : ''}
                      {d.spec_file && <> &middot; spec: {d.spec_file}</>}
                    </p>
                    {d.spec_preview && (
                      <p className="text-xs text-gray-500 mt-1 line-clamp-2">{d.spec_preview}</p>
                    )}
                  </div>
                  <div className="flex-shrink-0 ml-3">
                    {alreadyExists ? (
                      <span className="text-xs text-gray-500 bg-gray-700 px-2 py-1 rounded">
                        Already tracked
                      </span>
                    ) : (
                      <button
                        onClick={() => handleImport(d.slug.split('/').pop() || d.name)}
                        disabled={importProject.isPending}
                        className="px-3 py-1.5 rounded-md text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-50"
                      >
                        Import
                      </button>
                    )}
                  </div>
                </div>
              );})}
            </div>
            );
          })()}

          {discover.isError && (
            <p className="text-xs text-red-400">
              Discovery failed: {(discover.error as any)?.message}
            </p>
          )}
        </section>

        {/* Anthropic AI */}
        <section className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-white">Anthropic AI</h2>
          <p className="text-sm text-gray-500">
            Add your Anthropic API key to enable AI-powered project summaries and market research.
            Get a key at <a href="https://console.anthropic.com/" target="_blank" rel="noopener" className="text-indigo-400 hover:underline">console.anthropic.com</a>
          </p>
          <div>
            <label className="block text-sm text-gray-400 mb-1">API Key</label>
            <input
              type="password"
              value={anthropicKey}
              onChange={(e) => setAnthropicKey(e.target.value)}
              placeholder={anthropicKeySet ? '•••••••• (saved — enter a new key to replace)' : 'sk-ant-api03-xxxxxxxxxxxx'}
              className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono text-sm"
            />
          </div>
          {(anthropicKey || anthropicKeySet) && (
            <span className="text-xs text-green-500 bg-green-500/10 px-2 py-1 rounded inline-block">
              Key configured
            </span>
          )}
        </section>

        {/* GitHub Integration */}
        <section className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-white">GitHub Integration</h2>
          <p className="text-sm text-gray-500">
            Add a personal access token to enable commit tracking on your projects.
            Needs <code className="bg-gray-800 px-1 rounded">repo</code> scope for private repos.
          </p>
          <div>
            <label className="block text-sm text-gray-400 mb-1">Personal Access Token</label>
            <input
              type="password"
              value={githubToken}
              onChange={(e) => setGithubToken(e.target.value)}
              placeholder={githubTokenSet ? '•••••••• (saved — enter a new token to replace)' : 'ghp_xxxxxxxxxxxxxxxxxxxx'}
              className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono text-sm"
            />
          </div>
        </section>

        {/* Command Centre Prompt Templates */}
        <section className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-white">Command Centre Prompts</h2>
          <p className="text-sm text-gray-500">
            Customize the AI prompt templates used when generating feature specs from tasks.
            Leave blank to use defaults. Available variables: <code className="bg-gray-800 px-1 rounded text-xs">{'{{project_name}}'}</code>, <code className="bg-gray-800 px-1 rounded text-xs">{'{{project_tagline}}'}</code>, <code className="bg-gray-800 px-1 rounded text-xs">{'{{project_spec}}'}</code>, <code className="bg-gray-800 px-1 rounded text-xs">{'{{spec_files}}'}</code>, <code className="bg-gray-800 px-1 rounded text-xs">{'{{notes}}'}</code>, <code className="bg-gray-800 px-1 rounded text-xs">{'{{task_list}}'}</code>
          </p>
          <div>
            <label className="block text-sm text-gray-400 mb-1">System Prompt (AI role & rules)</label>
            <textarea
              value={commandSystemPrompt}
              onChange={(e) => setCommandSystemPrompt(e.target.value)}
              placeholder={`You are a product manager writing feature specs that will be given to Claude Code (an AI coding agent running inside the project directory with full codebase access).\n\nYour job is to describe WHAT needs to be built in clear, natural language. Do NOT describe HOW to build it...\n\n(Leave blank to use default)`}
              className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-mono resize-y"
              rows={8}
            />
          </div>
          <div>
            <label className="block text-sm text-gray-400 mb-1">User Prompt (what to generate)</label>
            <textarea
              value={commandUserPrompt}
              onChange={(e) => setCommandUserPrompt(e.target.value)}
              placeholder={`Write a feature spec for the project "{{project_name}}" ({{project_tagline}}).\n\n## Project Context\n{{project_spec}}\n\n## Features to Build\n{{task_list}}\n\nWrite a clear, natural language feature spec...\n\n(Leave blank to use default)`}
              className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-mono resize-y"
              rows={8}
            />
          </div>
          <button
            type="button"
            onClick={() => { setCommandSystemPrompt(''); setCommandUserPrompt(''); }}
            className="text-xs text-gray-500 hover:text-gray-300 transition-colors"
          >
            Reset to defaults
          </button>
        </section>

        {/* Model Pricing */}
        <section className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-white">Model Pricing</h2>
          <p className="text-sm text-gray-500">
            USD per million tokens. Used to estimate costs in the spend dashboard.
          </p>
          {modelPricing && (
            <div className="space-y-3">
              {Object.entries(modelPricing).map(([model, prices]: [string, any]) => {
                const edit = pricingEdits[model];
                const inputVal = edit?.input ?? String(prices.input);
                const outputVal = edit?.output ?? String(prices.output);
                return (
                  <div key={model} className="flex items-center gap-3">
                    <span className="text-xs text-gray-400 font-mono flex-1 truncate">{model}</span>
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-gray-600">In:</span>
                      <input
                        type="number"
                        step="0.01"
                        value={inputVal}
                        onChange={(e) => setPricingEdits(p => ({ ...p, [model]: { input: e.target.value, output: outputVal } }))}
                        className="w-20 bg-gray-800 rounded px-2 py-1 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-gray-600">Out:</span>
                      <input
                        type="number"
                        step="0.01"
                        value={outputVal}
                        onChange={(e) => setPricingEdits(p => ({ ...p, [model]: { input: inputVal, output: e.target.value } }))}
                        className="w-20 bg-gray-800 rounded px-2 py-1 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                );
              })}
              {Object.keys(pricingEdits).length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const updated: Record<string, { input: number; output: number }> = {};
                    for (const [model, edit] of Object.entries(pricingEdits)) {
                      updated[model] = { input: Number(edit.input), output: Number(edit.output) };
                    }
                    updateModelPricing.mutate(updated);
                    setPricingEdits({});
                  }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs"
                >
                  Save Pricing
                </button>
              )}
            </div>
          )}
        </section>

        {/* Terminal Server */}
        <section className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-white">Terminal Server</h2>
          <p className="text-sm text-gray-500">
            The terminal connects to a local WebSocket server running on your machine.
            Leave blank to use the default (<code className="bg-gray-800 px-1 rounded text-xs">ws://localhost:3000</code>).
          </p>
          <div>
            <label className="block text-sm text-gray-400 mb-1">Terminal WebSocket URL</label>
            <input
              value={terminalUrl}
              onChange={(e) => setTerminalUrl(e.target.value)}
              placeholder="ws://localhost:3000"
              className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono text-sm"
            />
          </div>
        </section>

        {/* Ideation Integration */}
        <section className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-white">Ideation Integration</h2>
          <p className="text-sm text-gray-500">
            Push projects to your Ideation app instance
            as nodes in a shared projects tree. Use the <span className="text-gray-300">Sync with Ideation</span> button
            on each project, or "Sync all" on the dashboard. The token must match Ideation's <code className="bg-gray-800 px-1 rounded text-xs">IMPORT_TOKEN</code>.
          </p>
          <div>
            <label className="block text-sm text-gray-400 mb-1">Ideation API URL</label>
            <input
              value={ideationApiUrl}
              onChange={(e) => setIdeationApiUrl(e.target.value)}
              placeholder="https://ideation.example.com"
              className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-sm text-gray-400 mb-1">Import Token (shared secret)</label>
            <input
              type="password"
              value={ideationToken}
              onChange={(e) => setIdeationToken(e.target.value)}
              placeholder={ideationTokenSet ? '•••••••• (saved — enter a new token to replace)' : "shared secret matching Ideation's import token"}
              className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono text-sm"
            />
          </div>
          {(ideationToken || ideationTokenSet) && (
            <span className="text-xs text-green-500 bg-green-500/10 px-2 py-1 rounded inline-block">
              Token configured
            </span>
          )}
        </section>

        {/* Machine Fleet */}
        <FleetSection />

        {/* Mobile App / API Tokens */}
        <ApiTokensSection />

        {/* Preferences */}
        <section className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-white">Preferences</h2>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-300">Auto-park inactive projects</p>
                <p className="text-xs text-gray-600">Suggest parking projects with no activity for 30+ days</p>
              </div>
              <span className="text-xs text-green-500 bg-green-500/10 px-2 py-1 rounded">Enabled</span>
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-300">Keyboard shortcuts</p>
                <p className="text-xs text-gray-600">Cmd+K (Command Palette), Cmd+N (Quick Add)</p>
              </div>
              <span className="text-xs text-green-500 bg-green-500/10 px-2 py-1 rounded">Enabled</span>
            </div>
          </div>
        </section>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            className="px-6 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors"
          >
            Save Settings
          </button>
          {saved && <span className="text-sm text-green-400">Saved!</span>}
        </div>
      </form>
    </div>
  );
}

function ApiTokensSection() {
  const [tokens, setTokens] = useState<any[]>([]);
  const [newTokenName, setNewTokenName] = useState('');
  const [expiresDays, setExpiresDays] = useState(90);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => { loadTokens(); }, []);

  async function loadTokens() {
    try {
      const res = await fetch('/api/api-tokens');
      if (res.ok) setTokens(await res.json());
    } catch {}
  }

  async function handleCreate() {
    if (!newTokenName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch('/api/api-tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newTokenName.trim(), expires_days: expiresDays }),
      });
      if (res.ok) {
        const data = await res.json();
        setCreatedToken(data.token);
        setNewTokenName('');
        loadTokens();
      }
    } finally { setCreating(false); }
  }

  async function handleDelete(id: string) {
    if (!confirm('Revoke this token? The mobile app will need a new one.')) return;
    await fetch(`/api/api-tokens/${id}`, { method: 'DELETE' });
    loadTokens();
  }

  return (
    <section className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
      <h2 className="text-lg font-semibold text-white">Mobile App / API Tokens</h2>
      <p className="text-sm text-gray-500">
        Generate tokens for the marshal mobile app. Each token grants full read/write access.
        The token is shown once upon creation — copy it to your mobile app settings.
      </p>

      {/* Created token display */}
      {createdToken && (
        <div className="bg-green-500/10 border border-green-500/20 rounded-lg p-4 space-y-2">
          <p className="text-sm text-green-400 font-medium">Token created! Copy it now — it won't be shown again.</p>
          <div className="flex items-center gap-2">
            <code className="flex-1 bg-gray-800 rounded px-3 py-2 text-xs text-green-300 font-mono break-all select-all">
              {createdToken}
            </code>
            <button
              onClick={() => { navigator.clipboard.writeText(createdToken); }}
              className="px-3 py-2 rounded bg-green-600 hover:bg-green-500 text-white text-xs shrink-0"
            >
              Copy
            </button>
          </div>
          <button
            onClick={() => setCreatedToken(null)}
            className="text-xs text-gray-500 hover:text-gray-300"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Create new token */}
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <label className="block text-sm text-gray-400 mb-1">Token Name</label>
          <input
            value={newTokenName}
            onChange={(e) => setNewTokenName(e.target.value)}
            placeholder="e.g. iPhone, Android tablet"
            className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div className="w-28">
          <label className="block text-sm text-gray-400 mb-1">Expires</label>
          <select
            value={expiresDays}
            onChange={(e) => setExpiresDays(Number(e.target.value))}
            className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm border border-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value={30}>30 days</option>
            <option value={90}>90 days</option>
            <option value={365}>1 year</option>
            <option value={0}>Never</option>
          </select>
        </div>
        <button
          onClick={handleCreate}
          disabled={creating || !newTokenName.trim()}
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
        >
          {creating ? 'Creating...' : 'Generate'}
        </button>
      </div>

      {/* Token list */}
      {tokens.length > 0 && (
        <div className="space-y-2 mt-4">
          <div className="text-xs text-gray-500 uppercase tracking-wider">Active Tokens</div>
          {tokens.map((t: any) => {
            const expired = t.expires_at && new Date(t.expires_at) < new Date();
            return (
              <div key={t.id} className={`flex items-center justify-between bg-gray-800 rounded-lg px-3 py-2 ${expired ? 'opacity-50' : ''}`}>
                <div className="min-w-0">
                  <span className="text-sm text-white">{t.name}</span>
                  <span className="text-xs text-gray-600 ml-2 font-mono">{t.token_prefix}...</span>
                  {expired && <span className="text-xs text-red-400 ml-2">expired</span>}
                </div>
                <div className="flex items-center gap-3 text-xs text-gray-500 shrink-0">
                  {t.last_used_at && <span>Last used {new Date(t.last_used_at).toLocaleDateString()}</span>}
                  {t.expires_at && !expired && <span>Expires {new Date(t.expires_at).toLocaleDateString()}</span>}
                  <button
                    onClick={() => handleDelete(t.id)}
                    className="text-red-400/60 hover:text-red-400 transition-colors"
                  >
                    Revoke
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function FleetSection() {
  const { data: machines = [] } = useMachines();
  const createMachine = useCreateMachine();
  const updateMachine = useUpdateMachine();
  const deleteMachine = useDeleteMachine();
  const [adding, setAdding] = useState(false);
  const [newHostname, setNewHostname] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newIp, setNewIp] = useState('');
  const [newTerminalUrl, setNewTerminalUrl] = useState('');
  const [newTags, setNewTags] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  function handleAdd() {
    if (!newHostname.trim() || !newTerminalUrl.trim()) return;
    createMachine.mutate(
      {
        hostname: newHostname.trim(),
        display_name: newDisplayName.trim() || newHostname.trim(),
        ip_address: newIp.trim() || undefined,
        terminal_url: newTerminalUrl.trim(),
        tags: newTags.split(',').map(t => t.trim()).filter(Boolean),
      },
      {
        onSuccess: () => {
          setAdding(false);
          setNewHostname('');
          setNewDisplayName('');
          setNewIp('');
          setNewTerminalUrl('');
          setNewTags('');
        },
      }
    );
  }

  function handleDelete(id: string, name: string) {
    if (!confirm(`Remove ${name} from the fleet?`)) return;
    deleteMachine.mutate(id);
  }

  function timeSince(dateStr: string | null): string {
    if (!dateStr) return 'never';
    const diff = Date.now() - new Date(dateStr).getTime();
    if (diff < 5000) return 'just now';
    if (diff < 60000) return `${Math.floor(diff / 1000)}s ago`;
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    return `${Math.floor(diff / 3600000)}h ago`;
  }

  const MARSHAL_URL = window.location.origin;

  return (
    <section className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-white">Machine Fleet</h2>
        <span className="text-xs text-gray-500">
          {machines.filter((m: any) => m.status === 'online').length}/{machines.length} online
        </span>
      </div>
      <p className="text-sm text-gray-500">
        Machines register automatically when their agent starts, or add one manually below.
      </p>

      {machines.length === 0 && !adding && (
        <div className="text-center py-6">
          <p className="text-gray-500 text-sm mb-2">No machines registered yet.</p>
          <p className="text-xs text-gray-600">Start the agent on a machine or add one manually.</p>
        </div>
      )}

      {/* Machine list */}
      <div className="space-y-3">
        {machines.map((m: any) => {
          const isOnline = m.status === 'online';
          const tags: string[] = (() => { try { return JSON.parse(m.tags || '[]'); } catch { return []; } })();
          const isExpanded = expandedId === m.id;

          return (
            <div key={m.id} className={`border rounded-lg overflow-hidden transition-colors ${isOnline ? 'border-green-500/20' : 'border-gray-800'}`}>
              <div
                className="px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-gray-800/50 transition-colors"
                onClick={() => setExpandedId(isExpanded ? null : m.id)}
              >
                <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${isOnline ? 'bg-green-400' : 'bg-gray-600'}`} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-white">{m.display_name}</span>
                    {m.ip_address && <span className="text-xs text-gray-500 font-mono">{m.ip_address}</span>}
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    Terminal: <span className="font-mono text-gray-400">{m.terminal_url}</span>
                    <span className="mx-1.5">&middot;</span>
                    Last seen: {timeSince(m.last_heartbeat_at)}
                  </div>
                  {tags.length > 0 && (
                    <div className="flex gap-1 mt-1">
                      {tags.map(tag => (
                        <span key={tag} className="text-[10px] px-1.5 py-0.5 rounded bg-gray-800 text-gray-400">{tag}</span>
                      ))}
                    </div>
                  )}
                </div>
                <span className="text-gray-600 text-sm">{isExpanded ? '▼' : '▶'}</span>
              </div>

              {isExpanded && (
                <div className="border-t border-gray-800 px-4 py-3 space-y-3 bg-gray-950/50">
                  {/* Per-machine toggles */}
                  <div className="space-y-2">
                    {[
                      { key: 'queue_processing', label: 'Queue Processing', desc: 'Pick up queued prompts for execution' },
                      { key: 'auto_sync', label: 'Auto-Sync', desc: 'Commit and push after execution' },
                      { key: 'auto_pull', label: 'Auto-Pull', desc: 'Pull when another machine pushes' },
                    ].map(toggle => (
                      <div key={toggle.key} className="flex items-center justify-between">
                        <div>
                          <p className="text-sm text-gray-300">{toggle.label}</p>
                          <p className="text-[10px] text-gray-600">{toggle.desc}</p>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            updateMachine.mutate({ id: m.id, [toggle.key]: m[toggle.key] ? 0 : 1 });
                          }}
                          className={`relative w-10 h-5 rounded-full transition-colors ${m[toggle.key] ? 'bg-green-600' : 'bg-gray-700'}`}
                        >
                          <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${m[toggle.key] ? 'translate-x-5' : 'translate-x-0.5'}`} />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Setup helper */}
                  <div className="border-t border-gray-800 pt-3">
                    <div className="text-xs text-gray-500 uppercase tracking-wider mb-2">Agent Setup Command</div>
                    <div className="relative">
                      <pre className="bg-gray-800 rounded-lg p-3 text-xs text-gray-300 font-mono overflow-x-auto whitespace-pre-wrap">
{`${m.ip_address ? `ssh ${m.hostname}\n` : ''}cd /path/to/marshal   # your clone of the repo
MARSHAL_URL=${MARSHAL_URL} \\
MARSHAL_TOKEN=<paste an API token>  \\
MACHINE_TAGS=${tags.join(',')} \\
npx tsx scripts/agent.ts`}
                      </pre>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const cmd = `cd /path/to/marshal\nMARSHAL_URL=${MARSHAL_URL} \\\nMARSHAL_TOKEN=<paste an API token> \\\nMACHINE_TAGS=${tags.join(',')} \\\nnpx tsx scripts/agent.ts`;
                          navigator.clipboard.writeText(cmd);
                        }}
                        className="absolute top-2 right-2 px-2 py-1 rounded text-[10px] bg-gray-700 hover:bg-gray-600 text-gray-300 transition-colors"
                      >
                        Copy
                      </button>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDelete(m.id, m.display_name); }}
                      className="text-xs text-red-400/60 hover:text-red-400 transition-colors"
                    >
                      Remove Machine
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add machine form */}
      {adding ? (
        <div className="border border-gray-700 rounded-lg p-4 space-y-3 bg-gray-950/50">
          <div className="text-xs text-gray-500 uppercase tracking-wider">Add Machine Manually</div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-400 mb-1">Hostname *</label>
              <input
                value={newHostname}
                onChange={(e) => setNewHostname(e.target.value)}
                placeholder="e.g. studio"
                className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Display Name</label>
              <input
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="e.g. Mac Studio"
                className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">IP Address</label>
              <input
                value={newIp}
                onChange={(e) => setNewIp(e.target.value)}
                placeholder="e.g. 192.168.1.42"
                className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Terminal WebSocket URL *</label>
              <input
                value={newTerminalUrl}
                onChange={(e) => setNewTerminalUrl(e.target.value)}
                placeholder="ws://192.168.1.42:3000"
                className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Tags (comma-separated)</label>
            <input
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder="dev, claude-code, always-on"
              className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setAdding(false)} className="px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-white transition-colors">
              Cancel
            </button>
            <button
              onClick={handleAdd}
              disabled={!newHostname.trim() || !newTerminalUrl.trim() || createMachine.isPending}
              className="px-4 py-1.5 rounded-lg text-sm bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors disabled:opacity-50"
            >
              {createMachine.isPending ? 'Adding...' : 'Add Machine'}
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setAdding(true)}
          className="w-full py-2 rounded-lg border border-dashed border-gray-700 text-sm text-gray-500 hover:text-gray-300 hover:border-gray-600 transition-colors"
        >
          + Add Machine Manually
        </button>
      )}
    </section>
  );
}

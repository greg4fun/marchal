// Canonical catalogs for granular access. Keys MUST match the backend
// (SECTION_PREFIXES in functions/api/[[route]].ts and the ProjectDetail tabs).

// Per-project components == the tabs inside ProjectDetail.
// `optIn` components are OFF by default and require an explicit grant (the
// opposite of the default opt-out visibility) — used for sensitive surfaces
// like the guardrailed member web terminal.
//
// After the 18→13 tab merge some keys gate a VIEW inside a surviving tab
// rather than a tab of their own: 'roadmap' = the Timeline view of Plan,
// 'local-specs' = the Specs section of Files, 'web-ai' = the Web mode of AI,
// 'activity' = the header activity popover. A merged tab is shown when the
// member holds EITHER constituent grant. ('workspace' was removed with its tab.)
export const PROJECT_COMPONENTS: { key: string; label: string; optIn?: boolean }[] = [
  { key: 'tasks', label: 'Tasks' },
  { key: 'spec', label: 'Specification' },
  { key: 'notes', label: 'Notes' },
  { key: 'plan', label: 'Plan' },
  { key: 'roadmap', label: 'Plan: Timeline view' },
  { key: 'command', label: 'Prompts' },
  { key: 'terminal', label: 'Terminal' },
  { key: 'vscode', label: 'VS Code' },
  { key: 'agent-runs', label: 'Agent Runs' },
  { key: 'workflow', label: 'Workflow' },
  { key: 'files', label: 'Files' },
  { key: 'ai', label: 'AI' },
  { key: 'local-specs', label: 'Files: Specs section' },
  { key: 'spend', label: 'Spend' },
  { key: 'activity', label: 'Activity (header popover)' },
  { key: 'vcs', label: 'Git Tree' },
  // Opt-in surfaces: off until explicitly granted. Web AI drives the owner's
  // authenticated claude.ai/ChatGPT/Gemini sessions via the browser extension,
  // so it's gated like the guardrailed web terminal rather than shown to all.
  { key: 'web-ai', label: 'AI: Web mode', optIn: true },
  { key: 'web_terminal', label: 'Web Terminal', optIn: true },
];

// Grantable global sections == top-nav areas (excludes always-superuser ones
// like Settings/Users and the always-on Projects/Dashboard).
export const GLOBAL_SECTIONS: { key: string; label: string; to: string }[] = [
  { key: 'focus', label: 'Focus', to: '/focus' },
  { key: 'list', label: 'List', to: '/list' },
  { key: 'mindmap', label: 'Map', to: '/mindmap' },
  { key: 'inbox', label: 'Inbox', to: '/inbox' },
  { key: 'agent-runs', label: 'Agents', to: '/agent-runs' },
  { key: 'review', label: 'Review', to: '/review' },
  { key: 'spend', label: 'Spend', to: '/spend' },
  { key: 'paperclip', label: 'Paperclip', to: '/paperclip' },
  { key: 'browser', label: 'Browser', to: '/browser' },
  { key: 'board', label: 'Board', to: '/board' },
  { key: 'cfo', label: 'CFO', to: '/cfo' },
];

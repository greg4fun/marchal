export type ProjectStatus = 'idea' | 'exploring' | 'building' | 'launched' | 'paused' | 'abandoned' | 'parked';
export type TaskStatus = 'todo' | 'in_progress' | 'blocked' | 'done';
export type TaskPriority = 'critical' | 'high' | 'medium' | 'low' | 'someday';
export type NoteType = 'text' | 'voice' | 'photo' | 'link' | 'ai_insight';

export type MachineStatus = 'online' | 'offline';
export type QueueEntryStatus = 'queued' | 'waiting_for_machine' | 'picked_up' | 'executing' | 'committed' | 'synced' | 'done' | 'error';
export type SyncStatus = 'idle' | 'pushing' | 'pulling' | 'conflict' | 'error';

export interface Project {
  id: string;
  name: string;
  slug: string;
  status: ProjectStatus;
  tagline: string | null;
  spec_md: string | null;
  goal: string | null;
  problem: string | null;
  solution: string | null;
  values_score: number;
  passion_score: number;
  market_fit_score: number;
  risk_failure_score: number;
  risk_success_score: number;
  ai_recommendation: string | null;
  ai_scored_at: string | null;
  github_repo_url: string | null;
  git_remote_url: string | null;
  github_last_commit_at: string | null;
  github_last_commit_msg: string | null;
  last_activity_at: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  color: string;
  icon: string;
  sort_order: number;
  project_path: string | null;
  default_machine_id: string | null;
  // Execution isolation (migration 0054). isolated=1 runs CLI/terminal/VS Code
  // surfaces inside a per-project Docker container mounting only /workspace.
  isolated?: number;
  isolation_mode?: IsolationMode;
  // In-container working dir override (migration 0061): a subfolder of /workspace to
  // start agents/terminals/code-server in (e.g. "apps/web" for a monorepo). Relative
  // to /workspace, sanitised at execution; blank/NULL = /workspace. Isolated-only.
  isolation_workdir?: string | null;
  // Opt-in (migration 0055): inject this host's LLM CLI logins (Claude Code/Codex/Gemini)
  // into the box so CLIs are pre-authenticated. Owner/trusted attach only — never members.
  share_cli_creds?: number;
  // Local dev + production endpoints (migration 0056).
  // local_port: stable hashed high port (20000–29999) for the project's local dev
  // server; NULL on legacy rows (the UI falls back to portForSlug(slug)).
  local_port?: number | null;
  // local_url: manual override for the local dev URL (migration 0057); blank =
  // auto-detect http://<machine LAN IP>:<local_port>.
  local_url?: string | null;
  // prod_url: Cloudflare Pages production URL, auto-captured from deploy output.
  prod_url?: string | null;
}

export type IsolationMode = 'frozen' | 'userspace' | 'apt';

export interface Task {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  completed_at: string | null;
  is_next_action: boolean | number;
  created_at: string;
  updated_at: string;
  sort_order: number;
}

export interface Note {
  id: string;
  project_id: string;
  content: string;
  note_type: NoteType;
  source_url: string | null;
  transcription_status: string;
  created_at: string;
}

export interface ActivityLogEntry {
  id: number;
  project_id: string;
  action: string;
  detail: string | null;
  created_at: string;
}

export interface DashboardProject extends Project {
  task_count: number;
  completed_task_count: number;
  note_count: number;
}

export interface DashboardSummary {
  projects: DashboardProject[];
  total_projects: number;
  active_projects: number;
  neglected_projects: number;
  tasks_completed_this_week: number;
}

// ─── Fleet Types ────────────────────────────────────────────

export interface Machine {
  id: string;
  hostname: string;
  display_name: string;
  ip_address: string | null;
  terminal_url: string;
  tags: string; // JSON array
  status: MachineStatus;
  last_heartbeat_at: string | null;
  queue_processing: number; // 0 or 1
  auto_sync: number;
  auto_pull: number;
  created_at: string;
  updated_at: string;
}

export interface ExecutionQueueEntry {
  id: string;
  project_id: string;
  prompt_id: string;
  target_machine_id: string;
  status: QueueEntryStatus;
  batch_id: string | null;
  prompt_title: string | null;
  prompt_md: string | null;
  error_message: string | null;
  picked_up_at: string | null;
  started_at: string | null;
  committed_at: string | null;
  synced_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface ExecutionLock {
  id: string;
  project_id: string;
  machine_id: string;
  queue_entry_id: string | null;
  locked_at: string;
  expires_at: string;
  released_at: string | null;
}

export interface SyncState {
  id: string;
  project_id: string;
  machine_id: string;
  status: SyncStatus;
  direction: 'push' | 'pull' | null;
  last_commit_hash: string | null;
  last_commit_message: string | null;
  last_sync_at: string | null;
  error_message: string | null;
  updated_at: string;
}

export interface ExecutionLogEntry {
  id: string;
  project_id: string;
  prompt_id: string | null;
  queue_entry_id: string | null;
  machine_id: string;
  action: string;
  method: 'queue' | 'manual';
  commit_hash: string | null;
  sync_outcome: string | null;
  detail: string | null;
  created_at: string;
}

export interface ProjectPathOverride {
  id: string;
  project_id: string;
  machine_id: string;
  path: string;
  created_at: string;
}

// ─── Operator modes: Investor pitch packs (Phase 5) ─────────────────────────
// Key arrays shared between the API (pack initialisation) and the web app
// (pitchBenchmarks.ts guidance/lint) so functions code never imports app code.

export const DECK_SLIDE_KEYS = [
  'title_thesis',
  'problem',
  'current_workaround',
  'product',
  'agent_reliability',
  'market',
  'defensibility',
  'traction',
  'business_model',
  'the_ask',
] as const;
export type DeckSlideKey = (typeof DECK_SLIDE_KEYS)[number];

export const DD_QUESTION_KEYS = [
  'model_independence',
  'labor_substitution',
  'data_defensibility',
  'reliability',
] as const;
export type DDQuestionKey = (typeof DD_QUESTION_KEYS)[number];

export type PitchAudience = 'vc' | 'internal' | 'enterprise';

export interface DeckSlide {
  key: DeckSlideKey;
  title: string;
  body_md: string;
  speaker_notes_md?: string;
}

export interface DDAnswer {
  question_key: DDQuestionKey;
  answer_md: string;
  status: 'empty' | 'draft' | 'pitch_ready';
}

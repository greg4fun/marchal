const BASE = '/api';

// One commit in the Git Tree graph. h=short hash, p=parent short hashes,
// refs=ref decorations (e.g. "HEAD -> main, origin/main"), s=subject.
export interface VcsCommit { h: string; p: string[]; refs: string; s: string; a: string; d: string; }

// A published Deckle deck as the API returns it — deliberately WITHOUT `token`
// (the server strips it; see publicDeck in the router). `code` is the access code
// for a private deck and is meant to be shown.
export interface DeckleDeck {
  id: string;
  project_id: string | null;
  kind: 'investor' | 'board';
  ref_id: string | null;
  title: string;
  slug: string;
  code: string | null;
  url: string;
  visibility: 'public' | 'private';
  published_at: string;
  question_count?: number;
  unanswered_count?: number;
}

export interface DeckleDeckQuestion {
  id: string;
  deck_id: string;
  question_id: string;
  slide_index: number;
  bullet_index: number;
  text: string;
  votes: number;
  asked_at: string | null;
  answered: number;
  answer_text: string | null;
  answered_by: string | null;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...options?.headers },
    ...options,
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(error.error || res.statusText);
  }
  return res.json();
}

export const api = {
  // Projects
  getProjects: (status?: string) =>
    request<any[]>(`/projects${status ? `?status=${status}` : ''}`),
  getProject: (idOrSlug: string) =>
    request<any>(`/projects/${idOrSlug}`),
  createProject: (data: any) =>
    request<any>('/projects', { method: 'POST', body: JSON.stringify(data) }),
  updateProject: (id: string, data: any) =>
    request<any>(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteProject: (id: string) =>
    request<any>(`/projects/${id}`, { method: 'DELETE' }),

  // README docs — generation is scheduled to the prompt agent (no paid API),
  // which writes README.md + README.html into the project repo itself.
  getReadme: (id: string) =>
    request<any>(`/projects/${id}/readme`),
  generateReadme: (id: string) =>
    request<any>(`/projects/${id}/readme/generate`, { method: 'POST' }),
  readmeHtmlUrl: (id: string, download = false) =>
    `${BASE}/projects/${id}/readme/html${download ? '?download=1' : ''}`,

  // Living SPEC.md — bootstrap generation is scheduled to the prompt agent
  // (no paid API); normal runs keep it updated inline afterwards.
  getSpecStatus: (id: string) =>
    request<any>(`/projects/${id}/spec/status`),
  generateSpec: (id: string) =>
    request<any>(`/projects/${id}/spec/generate`, { method: 'POST' }),

  // Ideation sync — push the project to the configured Ideation app instance
  // as a node in the shared projects tree. Cheap path uses the
  // README as overview; comprehensive runs the prompt agent for highlight +
  // architecture (no paid API).
  syncToIdeation: (id: string) =>
    request<any>(`/projects/${id}/ideation/sync`, { method: 'POST' }),
  syncToIdeationComprehensive: (id: string) =>
    request<any>(`/projects/${id}/ideation/sync-comprehensive`, { method: 'POST' }),
  syncAllToIdeation: () =>
    request<any>(`/ideation/sync-all`, { method: 'POST' }),

  // Tasks
  getTasks: (projectId: string) =>
    request<any[]>(`/projects/${projectId}/tasks`),
  getTasksWithChildren: (projectId: string) =>
    request<{ tasks: any[]; childTasks: any[]; children: any[] }>(`/projects/${projectId}/tasks-with-children`),
  createTask: (projectId: string, data: any) =>
    request<any>(`/projects/${projectId}/tasks`, { method: 'POST', body: JSON.stringify(data) }),
  voiceToTask: (projectId: string, audio_base64: string) =>
    request<any>(`/projects/${projectId}/tasks/voice`, { method: 'POST', body: JSON.stringify({ audio_base64 }) }),
  updateTask: (taskId: string, data: any) =>
    request<any>(`/tasks/${taskId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteTask: (taskId: string) =>
    request<any>(`/tasks/${taskId}`, { method: 'DELETE' }),

  // Notes
  getNotes: (projectId: string) =>
    request<any[]>(`/projects/${projectId}/notes`),
  createNote: (projectId: string, data: any) =>
    request<any>(`/projects/${projectId}/notes`, { method: 'POST', body: JSON.stringify(data) }),
  updateNote: (id: string, content: string) =>
    request<any>(`/notes/${id}`, { method: 'PUT', body: JSON.stringify({ content }) }),
  deleteNote: (id: string) =>
    request<any>(`/notes/${id}`, { method: 'DELETE' }),
  convertNoteToTask: (noteId: string, due_date?: string) =>
    request<any>(`/notes/${noteId}/convert-to-task`, { method: 'POST', body: JSON.stringify({ due_date }) }),

  // Activity
  getActivity: (projectId: string) =>
    request<any[]>(`/projects/${projectId}/activity`),

  // Local Specs
  getLocalSpecs: (projectId: string) =>
    request<any[]>(`/projects/${projectId}/local-specs`),
  getLocalSpec: (projectId: string, specId: string) =>
    request<any>(`/projects/${projectId}/local-specs/${specId}`),

  // Dashboard
  getDashboardSummary: () =>
    request<any>('/dashboard/summary'),
  getTodayTasks: () =>
    request<any>('/dashboard/today-tasks'),

  // Focus Areas
  getFocusAreas: () =>
    request<any[]>('/focus-areas'),
  createFocusArea: (data: { name: string; description?: string; color?: string }) =>
    request<any>('/focus-areas', { method: 'POST', body: JSON.stringify(data) }),
  updateFocusArea: (id: string, data: any) =>
    request<any>(`/focus-areas/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteFocusArea: (id: string) =>
    request<any>(`/focus-areas/${id}`, { method: 'DELETE' }),
  getFocusBoard: () =>
    request<{ areas: any[]; tasks: any[]; inboxItems: any[] }>('/focus-board'),
  getCompletedToday: () =>
    request<{ tasks: any[] }>('/tasks/completed-today'),
  setTaskFocusArea: (taskId: string, focusAreaId: string | null) =>
    request<any>(`/tasks/${taskId}/focus-area`, { method: 'PUT', body: JSON.stringify({ focus_area_id: focusAreaId }) }),
  setInboxFocusArea: (itemId: string, focusAreaId: string | null) =>
    request<any>(`/inbox/${itemId}/focus-area`, { method: 'PUT', body: JSON.stringify({ focus_area_id: focusAreaId }) }),
  completeInboxItem: (itemId: string) =>
    request<any>(`/inbox/${itemId}/complete`, { method: 'POST' }),

  // AI Analysis
  aiSummarize: (projectId: string) =>
    request<any>(`/projects/${projectId}/ai/summarize`, { method: 'POST' }),
  aiResearch: (projectId: string) =>
    request<any>(`/projects/${projectId}/ai/research`, { method: 'POST' }),

  // Attachments
  getAttachments: (projectId: string) =>
    request<any[]>(`/projects/${projectId}/attachments`),
  uploadAttachment: (projectId: string, data: { file_name: string; mime_type: string; data: string; source: string }) =>
    request<any>(`/projects/${projectId}/attachments`, { method: 'POST', body: JSON.stringify(data) }),
  getAttachment: (id: string) =>
    request<any>(`/attachments/${id}`),
  deleteAttachment: (id: string) =>
    request<any>(`/attachments/${id}`, { method: 'DELETE' }),
  transcribeAttachment: (id: string) =>
    request<any>(`/attachments/${id}/transcribe`, { method: 'POST' }),

  // Action Plans
  generateActionPlan: (projectId: string, data: any) =>
    request<any>(`/projects/${projectId}/ai/action-plan`, { method: 'POST', body: JSON.stringify(data) }),
  // Generate from project code via the prompt agent (no paid API call).
  generateActionPlanFromCode: (projectId: string, data: any) =>
    request<any>(`/projects/${projectId}/ai/action-plan/from-code`, { method: 'POST', body: JSON.stringify(data) }),
  getActionPlanGenStatus: (projectId: string) =>
    request<any>(`/projects/${projectId}/action-plan/status`),
  // New: plan = ordered chain of single-run prompts, generated by the prompt agent.
  generatePlanFromCode: (projectId: string, task_ids: string[]) =>
    request<any>(`/projects/${projectId}/ai/plan/from-code`, { method: 'POST', body: JSON.stringify({ task_ids }) }),
  getPlanGenStatus: (projectId: string) =>
    request<any>(`/projects/${projectId}/plan/status`),
  runActionPlan: (planId: string) =>
    request<any>(`/action-plans/${planId}/run`, { method: 'POST' }),
  stopActionPlan: (planId: string) =>
    request<any>(`/action-plans/${planId}/stop`, { method: 'POST' }),
  getActionPlans: (projectId: string) =>
    request<any[]>(`/projects/${projectId}/action-plans`),
  getActionPlan: (planId: string) =>
    request<any>(`/action-plans/${planId}`),
  deleteActionPlan: (planId: string) =>
    request<any>(`/action-plans/${planId}`, { method: 'DELETE' }),

  // GTM / Launch plans (board-generated go-to-market strategy + checklist)
  getGtmPlan: (projectId: string) =>
    request<any>(`/projects/${projectId}/gtm-plan`),
  generateGtmPlan: (projectId: string) =>
    request<any>(`/projects/${projectId}/gtm-plan/generate`, { method: 'POST', body: JSON.stringify({}) }),
  retryGtmPlan: (planId: string) =>
    request<any>(`/gtm-plans/${planId}/retry`, { method: 'POST' }),
  deleteGtmPlan: (planId: string, deleteTasks: boolean) =>
    request<any>(`/gtm-plans/${planId}`, { method: 'DELETE', body: JSON.stringify({ delete_tasks: deleteTasks }) }),
  deleteActionPlanPhase: (phaseId: string) =>
    request<any>(`/action-plan-phases/${phaseId}`, { method: 'DELETE' }),

  // Daily Focus
  getFocusToday: () =>
    request<any>('/focus/today'),
  saveFocusToday: (taskIds: string[]) =>
    request<any>('/focus/today', { method: 'POST', body: JSON.stringify({ task_ids: taskIds }) }),

  // Inbox
  captureInbox: (data: string | { content: string; focus_area_id?: string | null; due_date?: string }) =>
    request<any>('/inbox', { method: 'POST', body: JSON.stringify(typeof data === 'string' ? { content: data } : data) }),
  captureInboxVoice: (audioData: string) =>
    request<any>('/inbox', { method: 'POST', body: JSON.stringify({ content_type: 'voice', audio_data: audioData }) }),
  transcribeInbox: (id: string) =>
    request<any>(`/inbox/${id}/transcribe`, { method: 'POST' }),
  getInbox: () =>
    request<any[]>('/inbox'),
  getInboxCount: () =>
    request<any>('/inbox/count'),
  processInbox: (id: string, data: any) =>
    request<any>(`/inbox/${id}/process`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteInbox: (id: string) =>
    request<any>(`/inbox/${id}`, { method: 'DELETE' }),

  // Weekly Review
  generateWeeklyReview: () =>
    request<any>('/review/weekly/generate', { method: 'POST' }),
  getLatestReview: () =>
    request<any>('/review/weekly/latest'),
  updateReview: (id: string, data: any) =>
    request<any>(`/review/weekly/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  // Dashboard extras
  getNudges: () =>
    request<any[]>('/dashboard/nudges'),
  getStreak: () =>
    request<any>('/streak'),

  // Command Centre
  generateCommandPrompt: (projectId: string, task_ids: string[]) =>
    request<any>(`/projects/${projectId}/command-prompt`, { method: 'POST', body: JSON.stringify({ task_ids }) }),
  // Generate the prompt from the project's live code via the prompt agent (no paid API).
  generateCommandPromptFromCode: (projectId: string, task_ids: string[]) =>
    request<any>(`/projects/${projectId}/command-prompt/from-code`, { method: 'POST', body: JSON.stringify({ task_ids }) }),
  getCommandPromptGenStatus: (projectId: string) =>
    request<any>(`/projects/${projectId}/command-prompt/status`),
  // Implement Now: one-click task → prompt → execute → deploy pipeline.
  implementTask: (projectId: string, taskId: string) =>
    request<any>(`/projects/${projectId}/tasks/${taskId}/implement`, { method: 'POST' }),
  createCommandPrompt: (projectId: string, data: { title: string; prompt_md: string; agent_provider?: string; agent_model?: string }) =>
    request<any>(`/projects/${projectId}/command-prompts`, { method: 'POST', body: JSON.stringify(data) }),
  getCommandPrompts: (projectId: string) =>
    request<any[]>(`/projects/${projectId}/command-prompts`),
  getAllCommandPrompts: () =>
    request<any[]>('/command-prompts'),
  getCommandPrompt: (id: string) =>
    request<any>(`/command-prompts/${id}`),
  updateCommandPrompt: (id: string, data: any) =>
    request<any>(`/command-prompts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteCommandPrompt: (id: string) =>
    request<any>(`/command-prompts/${id}`, { method: 'DELETE' }),
  getAutoQueue: () =>
    request<any[]>('/command-prompts/auto-queue'),

  // Live terminal approvals (Revenue tab): Claude Code permission prompts the
  // fleet agent captured from interactive sessions.
  getTerminalApprovals: () =>
    request<any[]>('/terminal-approvals'),
  answerTerminalApproval: (id: string, answer: string, answer_label?: string) =>
    request<any>(`/terminal-approvals/${id}/answer`, { method: 'POST', body: JSON.stringify({ answer, answer_label }) }),

  // Agent Runs
  getAgentRuns: (params?: { project_id?: string; status?: string; since?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.project_id) qs.set('project_id', params.project_id);
    if (params?.status) qs.set('status', params.status);
    if (params?.since) qs.set('since', params.since);
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString();
    return request<any[]>(`/agent-runs${q ? `?${q}` : ''}`);
  },
  getAgentRun: (id: string) =>
    request<any>(`/agent-runs/${id}`),
  createAgentRun: (data: { project_id: string; prompt_id: string }) =>
    request<any>('/agent-runs', { method: 'POST', body: JSON.stringify(data) }),
  updateAgentRun: (id: string, data: any) =>
    request<any>(`/agent-runs/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  getAgentRunStats: () =>
    request<any>('/agent-runs/stats/recent'),
  summarizeAgentRun: (id: string) =>
    request<any>(`/agent-runs/${id}/summarize`, { method: 'POST' }),

  // Coach
  getCoachProfile: () =>
    request<Record<string, string>>('/coach/profile'),
  updateCoachProfile: (key: string, value: string) =>
    request<any>('/coach/profile', { method: 'PUT', body: JSON.stringify({ key, value }) }),
  getCoachMessages: (limit = 50) =>
    request<any[]>(`/coach/messages?limit=${limit}`),
  clearCoachMessages: () =>
    request<any>('/coach/messages', { method: 'DELETE' }),
  getCoachContext: () =>
    request<any>('/coach/context'),
  getLatestCheckin: () =>
    request<any>('/coach/checkin/latest'),
  submitCheckin: (data: { energy_level: number; weekly_win?: string; weekly_release?: string }) =>
    request<any>('/coach/checkin', { method: 'POST', body: JSON.stringify(data) }),
  refreshAllProjectKnowledge: () =>
    request<{ ok: boolean; queued: number }>('/coach/refresh-all-projects', { method: 'POST' }),

  // Chairman chat (async bridge — assistant reply lands via polling)
  getChairmanMessages: (limit = 100, source?: string) =>
    request<any[]>(`/chairman/messages?limit=${limit}${source ? `&source=${encodeURIComponent(source)}` : ''}`),
  sendChairmanMessage: (content: string) =>
    request<any>('/chairman/messages', { method: 'POST', body: JSON.stringify({ content }) }),
  clearChairmanMessages: () =>
    request<any>('/chairman/messages', { method: 'DELETE' }),

  // Weekly board meetings
  getBoardMeetings: () =>
    request<any[]>('/board/meetings'),
  getBoardMeeting: (id: string) =>
    request<any>(`/board/meetings/${id}`),
  conveneBoardMeeting: () =>
    request<any>('/board/meetings', { method: 'POST', body: JSON.stringify({}) }),
  getBoardActionables: (status?: string) =>
    request<any[]>(`/board/actionables${status && status !== 'all' ? `?status=${status}` : ''}`),
  approveMeetingActionable: (id: string, data: { final_text: string; target: 'chairman' | 'project'; project_id?: string | null }) =>
    request<any>(`/board/meetings/actionables/${id}/approve`, { method: 'POST', body: JSON.stringify(data) }),
  approveMeetingActionableAsTask: (id: string, data: { final_text: string; project_id: string }) =>
    request<any>(`/board/meetings/actionables/${id}/approve-task`, { method: 'POST', body: JSON.stringify(data) }),
  dismissMeetingActionable: (id: string) =>
    request<any>(`/board/meetings/actionables/${id}/dismiss`, { method: 'POST' }),

  // Doctor agent + Platform Improvement Book
  getImprovementBook: (status?: string) =>
    request<any>(`/doctor/book${status && status !== 'all' ? `?status=${status}` : ''}`),
  updateBookEntry: (id: string, data: { status?: string; severity?: string }) =>
    request<any>(`/doctor/book/entries/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  promoteBookEntry: (id: string, project_id: string) =>
    request<any>(`/doctor/book/entries/${id}/promote`, { method: 'POST', body: JSON.stringify({ project_id }) }),
  getDoctorRuns: (limit = 10) =>
    request<any[]>(`/doctor/runs?limit=${limit}`),
  runDoctorCheck: () =>
    request<any>('/doctor/runs', { method: 'POST', body: JSON.stringify({ trigger: 'manual' }) }),
  getDoctorCursors: () =>
    request<any[]>('/doctor/cursors'),

  // Generic speech-to-text (Workers AI Whisper)
  transcribeAudio: (audio_base64: string) =>
    request<{ transcription: string }>('/transcribe', { method: 'POST', body: JSON.stringify({ audio_base64 }) }),

  // Scheduler (master fleet agent dispatches; UI manages jobs)
  getSchedulerJobs: () =>
    request<any[]>('/scheduler/jobs'),
  createSchedulerJob: (data: any) =>
    request<any>('/scheduler/jobs', { method: 'POST', body: JSON.stringify(data) }),
  updateSchedulerJob: (id: string, data: any) =>
    request<any>(`/scheduler/jobs/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteSchedulerJob: (id: string) =>
    request<any>(`/scheduler/jobs/${id}`, { method: 'DELETE' }),
  getSchedulerJobRuns: (id: string, limit = 50) =>
    request<any[]>(`/scheduler/jobs/${id}/runs?limit=${limit}`),
  runSchedulerJobNow: (id: string) =>
    request<any>(`/scheduler/jobs/${id}/run-now`, { method: 'POST' }),

  // Personal profile (atomic self-knowledge facts)
  getPersonalFacts: (category?: string) =>
    request<any[]>(`/me/facts${category ? `?category=${encodeURIComponent(category)}` : ''}`),
  createPersonalFact: (data: { category: string; content: string; source?: string; pinned?: boolean }) =>
    request<any>('/me/facts', { method: 'POST', body: JSON.stringify(data) }),
  createPersonalFactsBulk: (facts: { category: string; content: string; source?: string; pinned?: boolean }[]) =>
    request<{ created: number; facts: any[] }>('/me/facts/bulk', { method: 'POST', body: JSON.stringify({ facts }) }),
  updatePersonalFact: (id: string, data: { category?: string; content?: string; pinned?: boolean }) =>
    request<any>(`/me/facts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deletePersonalFact: (id: string) =>
    request<any>(`/me/facts/${id}`, { method: 'DELETE' }),
  parsePersonalFacts: (text: string) =>
    request<{ facts: { category: string; content: string }[] }>('/me/facts/parse', {
      method: 'POST', body: JSON.stringify({ text }),
    }),
  importPersonalFactsFromProfile: () =>
    request<{ facts: { category: string; content: string }[] }>('/me/facts/import-profile', { method: 'POST' }),

  // AI Spend
  getAiSpend: () =>
    request<any>('/ai-spend'),
  getProjectSpend: (projectId: string) =>
    request<any>(`/ai-spend/project/${projectId}`),
  getBudgetCheck: (projectId: string) =>
    request<any>(`/ai-spend/budget-check/${projectId}`),
  getModelPricing: () =>
    request<any>('/ai-spend/pricing'),
  updateModelPricing: (pricing: Record<string, { input: number; output: number }>) =>
    request<any>('/ai-spend/pricing', { method: 'PUT', body: JSON.stringify(pricing) }),

  // Agent Context
  getAgentContext: (projectId: string) =>
    request<any>(`/projects/${projectId}/agent-context`),
  updateAgentContext: (projectId: string, data: { run_id?: string; prompt_id?: string; run_summary?: string; run_output?: string }) =>
    request<any>(`/projects/${projectId}/agent-context/update`, { method: 'POST', body: JSON.stringify(data) }),
  resetAgentContext: (projectId: string) =>
    request<any>(`/projects/${projectId}/agent-context`, { method: 'DELETE' }),

  // Documentation Freshness
  getDocFreshness: (projectId: string) =>
    request<{
      project_id: string;
      is_stale: boolean;
      reason: 'fresh' | 'never_refreshed' | 'commits_since_refresh' | 'no_git_info';
      last_documentation_update: string | null;
      last_known_commit_at: string | null;
      last_known_commit_sha: string | null;
      github_last_commit_at: string | null;
      latest_commit_at: string | null;
      last_doc_check_at: string | null;
      days_stale: number | null;
    }>(`/projects/${projectId}/doc-freshness`),
  markDocRefreshed: (projectId: string) =>
    request<{ ok: true; last_documentation_update: string; last_doc_check_at: string }>(
      `/projects/${projectId}/doc-freshness/mark-refreshed`,
      { method: 'POST' }
    ),
  requestDocRefresh: (projectId: string) =>
    request<{ ok: true; doc_refresh_pending: number }>(
      `/projects/${projectId}/doc-freshness/request-refresh`,
      { method: 'POST' }
    ),

  // Task Analysis
  analyseTasks: (projectId: string) =>
    request<any>(`/projects/${projectId}/tasks/analyse`, { method: 'POST' }),
  summarizeTask: (taskId: string) =>
    request<{ title: string; description: string }>(`/tasks/${taskId}/summarize`, { method: 'POST' }),
  summarizeAllTasks: (projectId: string) =>
    request<any>(`/projects/${projectId}/tasks/summarize-all`, { method: 'POST' }),

  // Prompt Split (Phase 2)
  analyseSplit: (promptId: string) =>
    request<any>(`/command-prompts/${promptId}/analyse-split`, { method: 'POST' }),
  splitPrompt: (promptId: string, phases: Array<{ phase_number: number; label: string; instructions: string }>) =>
    request<any>(`/command-prompts/${promptId}/split`, { method: 'POST', body: JSON.stringify({ phases }) }),

  // Dependencies (Phase 3)
  setDependencies: (promptId: string, depends_on: string[]) =>
    request<any>(`/command-prompts/${promptId}/dependencies`, { method: 'PUT', body: JSON.stringify({ depends_on }) }),
  getDependencyGraph: (projectId: string) =>
    request<any>(`/projects/${projectId}/command-prompts/dependency-graph`),
  forceExecute: (promptId: string, reason?: string) =>
    request<any>(`/command-prompts/${promptId}/force-execute`, { method: 'POST', body: JSON.stringify({ confirm_override: true, reason }) }),

  // Status Snapshots (Phase 4)
  getStatusSnapshot: (projectId: string) =>
    request<any>(`/projects/${projectId}/status-snapshot`),
  getPromptSnapshot: (promptId: string) =>
    request<any>(`/command-prompts/${promptId}/status-snapshot`),
  completeWithSnapshot: (promptId: string) =>
    request<any>(`/command-prompts/${promptId}/complete-with-snapshot`, { method: 'POST' }),

  // ─── Fleet: Machines ────────────────────────────────────
  getMachines: () =>
    request<any[]>('/machines'),
  getMachine: (id: string) =>
    request<any>(`/machines/${id}`),
  createMachine: (data: { hostname: string; display_name?: string; ip_address?: string; terminal_url: string; tags?: string[] }) =>
    request<any>('/machines', { method: 'POST', body: JSON.stringify(data) }),
  updateMachine: (id: string, data: any) =>
    request<any>(`/machines/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteMachine: (id: string) =>
    request<any>(`/machines/${id}`, { method: 'DELETE' }),

  // ─── Fleet: Execution Queue ─────────────────────────────
  getExecutionQueue: (params?: { project_id?: string; machine_id?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.project_id) qs.set('project_id', params.project_id);
    if (params?.machine_id) qs.set('machine_id', params.machine_id);
    if (params?.status) qs.set('status', params.status);
    const q = qs.toString();
    return request<any[]>(`/execution-queue${q ? `?${q}` : ''}`);
  },
  queueExecution: (data: { project_id: string; prompt_id: string; target_machine_id?: string; batch_id?: string }) =>
    request<any>('/execution-queue', { method: 'POST', body: JSON.stringify(data) }),
  updateQueueEntry: (id: string, data: any) =>
    request<any>(`/execution-queue/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  respondToDirty: (id: string, action: string) =>
    request<any>(`/execution-queue/${id}/dirty-response`, { method: 'POST', body: JSON.stringify({ action }) }),

  // ─── Fleet: Execution Locks ─────────────────────────────
  getExecutionLocks: (projectId?: string) => {
    const qs = projectId ? `?project_id=${projectId}` : '';
    return request<any[]>(`/execution-locks${qs}`);
  },
  releaseLock: (id: string) =>
    request<any>(`/execution-locks/${id}`, { method: 'DELETE' }),
  releaseProjectLock: (projectId: string) =>
    request<any>('/execution-locks/release', { method: 'POST', body: JSON.stringify({ project_id: projectId }) }),

  // ─── Fleet: Sync State ──────────────────────────────────
  getSyncState: (params?: { project_id?: string; machine_id?: string }) => {
    const qs = new URLSearchParams();
    if (params?.project_id) qs.set('project_id', params.project_id);
    if (params?.machine_id) qs.set('machine_id', params.machine_id);
    const q = qs.toString();
    return request<any[]>(`/sync-state${q ? `?${q}` : ''}`);
  },
  updateSyncState: (data: any) =>
    request<any>('/sync-state', { method: 'PUT', body: JSON.stringify(data) }),

  // ─── Fleet: Execution Log ──────────────────────────────
  getExecutionLog: (params?: { project_id?: string; machine_id?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.project_id) qs.set('project_id', params.project_id);
    if (params?.machine_id) qs.set('machine_id', params.machine_id);
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString();
    return request<any[]>(`/execution-log${q ? `?${q}` : ''}`);
  },

  // ─── Notes Export ──────────────────────────────────────
  exportNotes: (projectId: string) =>
    request<any>(`/projects/${projectId}/notes/export`),

  // ─── Project Git Setup ────────────────────────────────
  getMachinesList: () =>
    request<any[]>('/machines'),

  // ─── Prompt Enhancement ────────────────────────────────
  addGuardrails: (promptId: string) =>
    request<any>(`/command-prompts/${promptId}/add-guardrails`, { method: 'POST' }),
  resolveQuestions: (promptId: string) =>
    request<any>(`/command-prompts/${promptId}/resolve-questions`, { method: 'POST' }),

  // ─── Fleet: Project Path Overrides ──────────────────────
  getPathOverrides: (projectId: string) =>
    request<any[]>(`/projects/${projectId}/path-overrides`),
  setPathOverride: (projectId: string, machineId: string, path: string) =>
    request<any>(`/projects/${projectId}/path-overrides`, { method: 'PUT', body: JSON.stringify({ machine_id: machineId, path }) }),

  // ─── Workspace Management ─────────────────────────────
  getWorkspaceConfigs: (projectId?: string) => {
    const qs = projectId ? `?project_id=${projectId}` : '';
    return request<any[]>(`/workspace-configs${qs}`);
  },
  createWorkspaceConfig: (data: any) =>
    request<any>('/workspace-configs', { method: 'POST', body: JSON.stringify(data) }),
  updateWorkspaceConfig: (id: string, data: any) =>
    request<any>(`/workspace-configs/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteWorkspaceConfig: (id: string) =>
    request<any>(`/workspace-configs/${id}`, { method: 'DELETE' }),
  activateWorkspace: (projectId: string, configId?: string) =>
    request<any>('/workspace/activate', { method: 'POST', body: JSON.stringify({ project_id: projectId, config_id: configId }) }),

  // ─── Browser Sessions & Snapshots ─────────────────────
  getBrowserSessions: (limit = 20) =>
    request<any[]>(`/browser-sessions?limit=${limit}`),
  getLatestBrowserSession: () =>
    request<any>('/browser-sessions/latest'),
  getBrowserSnapshots: (projectId?: string) => {
    const qs = projectId ? `?project_id=${projectId}` : '';
    return request<any[]>(`/browser-snapshots${qs}`);
  },
  deleteBrowserSnapshot: (id: string) =>
    request<any>(`/browser-snapshots/${id}`, { method: 'DELETE' }),

  // Browser history
  getBrowserHistoryStats: () =>
    request<any>('/browser-history/stats'),
  searchBrowserHistory: (params: { search?: string; domain?: string; browser_id?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.domain) qs.set('domain', params.domain);
    if (params.browser_id) qs.set('browser_id', params.browser_id);
    if (params.limit) qs.set('limit', String(params.limit));
    return request<any[]>(`/browser-history?${qs.toString()}`);
  },
  getBrowsers: () =>
    request<any[]>('/browsers'),
  // Enqueue a desktop arrangement: the extension reorganizes tabs into one window
  // per group; the local macOS spaces daemon places each window on its own desktop.
  arrangeDesktops: (strategy: 'logical' | 'project' | 'domain' = 'logical') =>
    request<{ id: string; strategy: string }>('/browser/arrange-desktops', {
      method: 'POST',
      body: JSON.stringify({ strategy }),
    }),

  // ─── AI Memories (parsed AI chats from the extension) ─────
  // Enqueue a "grab open AI tabs" job the extension picks up and scrapes.
  grabAiMemories: () =>
    request<{ id: string }>('/browser/grab-memories', { method: 'POST', body: '{}' }),
  getAiMemories: (search = '', provider = '') => {
    const qs = new URLSearchParams();
    if (search) qs.set('search', search);
    if (provider) qs.set('provider', provider);
    const q = qs.toString();
    return request<any[]>(`/ai-memories${q ? `?${q}` : ''}`);
  },
  getAiMemory: (id: string) =>
    request<any>(`/ai-memories/${id}`),
  updateAiMemory: (id: string, data: { title?: string; content?: string }) =>
    request<any>(`/ai-memories/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteAiMemory: (id: string) =>
    request<any>(`/ai-memories/${id}`, { method: 'DELETE' }),
  createAiMemory: (data: { title?: string; content: string }) =>
    request<any>('/ai-memories', { method: 'POST', body: JSON.stringify(data) }),

  // Read-later saved pages + pastes (imported from pastebin, edits write back).
  getSavedPages: (read?: '0' | '1') =>
    request<any[]>(`/saved-pages${read ? `?read=${read}` : ''}`),
  updateSavedPage: (id: string, data: { read?: boolean; note?: string; title?: string }) =>
    request<any>(`/saved-pages/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteSavedPage: (id: string) =>
    request<any>(`/saved-pages/${id}`, { method: 'DELETE' }),
  getPastes: () => request<any[]>('/pastes'),
  getPaste: (id: string) => request<any>(`/pastes?full=1`).then((rows) => rows.find((p: any) => p.id === id)),
  updatePaste: (id: string, content: string) =>
    request<any>(`/pastes/${id}`, { method: 'PUT', body: JSON.stringify({ content }) }),

  // ─── Orchestrator (Paperclip) ─────────────────────────
  orchestratorHealth: () =>
    request<any>('/orchestrator/health').catch(() => null),
  orchestratorCompanies: () =>
    request<any[]>('/orchestrator/companies').catch(() => []),
  orchestratorClassify: (command: string) =>
    request<any>('/orchestrator/classify', { method: 'POST', body: JSON.stringify({ command }) }),
  orchestratorDispatch: (command: string, companyKey?: string) =>
    request<any>('/orchestrator/dispatch', { method: 'POST', body: JSON.stringify({ command, company_key: companyKey }) }),
  orchestratorStatus: () =>
    request<any>('/orchestrator/status').catch(() => null),
  orchestratorHistory: (limit = 20) =>
    request<any[]>(`/orchestrator/history?limit=${limit}`).catch(() => []),

  // ─── Agent Inbox ──────────────────────────────────────
  getAgentInboxIssues: () =>
    request<any[]>('/orchestrator/inbox'),
  getAgentInboxSummaries: () =>
    request<any[]>('/orchestrator/inbox/summarize', { method: 'POST' }),
  submitAgentInboxResponse: (companyId: string, issueId: string, data: any) =>
    request<any>(`/orchestrator/inbox/${companyId}/${issueId}/respond`, { method: 'POST', body: JSON.stringify(data) }),

  // Workflow Automation
  getWorkflowLog: (projectId: string) =>
    request<any[]>(`/projects/${projectId}/workflow-log`),
  processWorkflow: (projectId: string) =>
    request<any>(`/projects/${projectId}/workflow/process`, { method: 'POST' }),
  deployProject: (projectId: string, confirmed: boolean) =>
    request<any>(`/projects/${projectId}/deploy`, { method: 'POST', body: JSON.stringify({ confirmed }) }),

  // ─── Web AI jobs (browser-driven LLM via the extension) ──
  getBrowserJobs: (projectId: string) =>
    request<any[]>(`/browser-jobs?project_id=${encodeURIComponent(projectId)}`),
  createBrowserJob: (data: { project_id?: string; provider: string; prompt: string; mode?: string; write_to_disk?: boolean }) =>
    request<any>('/browser-jobs', { method: 'POST', body: JSON.stringify(data) }),

  // ─── Board of Directors ─────────────────────────────────
  getBoardAgents: () =>
    request<any[]>('/board/agents'),
  createBoardAgent: (data: any) =>
    request<any>('/board/agents', { method: 'POST', body: JSON.stringify(data) }),
  updateBoardAgent: (id: string, data: any) =>
    request<any>(`/board/agents/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteBoardAgent: (id: string) =>
    request<any>(`/board/agents/${id}`, { method: 'DELETE' }),
  getBoardQueries: (limit = 20) =>
    request<any[]>(`/board/queries?limit=${limit}`),
  getBoardQuery: (id: string) =>
    request<any>(`/board/queries/${id}`),
  createBoardQuery: (query_text: string) =>
    request<any>('/board/queries', { method: 'POST', body: JSON.stringify({ query_text, initiated_by: 'ceo' }) }),
  updateBoardQuery: (id: string, data: any) =>
    request<any>(`/board/queries/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  updateBoardResponse: (id: string, data: any) =>
    request<any>(`/board/responses/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  // Board query comments
  getBoardQueryComments: (queryId: string) =>
    request<any[]>(`/board/queries/${queryId}/comments`),
  createBoardQueryComment: (queryId: string, content: string) =>
    request<any>(`/board/queries/${queryId}/comments`, { method: 'POST', body: JSON.stringify({ content, author: 'ceo' }) }),

  // Board query attachments
  getBoardQueryAttachments: (queryId: string) =>
    request<any[]>(`/board/queries/${queryId}/attachments`),
  createBoardQueryAttachment: (queryId: string, data: { file_name: string; mime_type: string; data: string }) =>
    request<any>(`/board/queries/${queryId}/attachments`, { method: 'POST', body: JSON.stringify(data) }),
  deleteBoardQueryAttachment: (id: string) =>
    request<any>(`/board/attachments/${id}`, { method: 'DELETE' }),

  // Agent memory
  getAgentMemory: (agentId: string, type?: string) =>
    request<any[]>(`/board/agents/${agentId}/memory${type ? `?type=${type}` : ''}`),
  createAgentMemory: (agentId: string, data: { memory_type?: string; content: string; metadata?: any }) =>
    request<any>(`/board/agents/${agentId}/memory`, { method: 'POST', body: JSON.stringify(data) }),
  clearAgentMemory: (agentId: string, type?: string) =>
    request<any>(`/board/agents/${agentId}/memory${type ? `?type=${type}` : ''}`, { method: 'DELETE' }),

  // Agent benchmarks
  getAgentBenchmarks: (agentId: string) =>
    request<any[]>(`/board/agents/${agentId}/benchmarks`),
  createAgentBenchmark: (agentId: string, data: { task_description: string; score?: number; duration_seconds?: number; notes?: string }) =>
    request<any>(`/board/agents/${agentId}/benchmarks`, { method: 'POST', body: JSON.stringify(data) }),
  deleteAgentBenchmark: (id: string) =>
    request<any>(`/board/benchmarks/${id}`, { method: 'DELETE' }),

  // Agent questions
  getAgentQuestions: (params?: { agent_id?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.agent_id) qs.set('agent_id', params.agent_id);
    if (params?.status) qs.set('status', params.status);
    const q = qs.toString();
    return request<any[]>(`/board/agent-questions${q ? `?${q}` : ''}`);
  },
  createAgentQuestion: (data: { from_agent_id: string; question_text: string; target_role?: string; query_id?: string }) =>
    request<any>('/board/agent-questions', { method: 'POST', body: JSON.stringify(data) }),
  answerAgentQuestion: (id: string, answer_text: string) =>
    request<any>(`/board/agent-questions/${id}`, { method: 'PUT', body: JSON.stringify({ answer_text, status: 'answered' }) }),

  // Agent session management
  killAgentSession: (agentId: string) =>
    request<any>(`/board/agents/${agentId}/kill-session`, { method: 'POST' }),

  // Agent suggestion/recommendation
  suggestAgent: (promptText: string) =>
    request<any>('/board/suggest-agent', { method: 'POST', body: JSON.stringify({ prompt_text: promptText }) }),
  recommendAgent: (promptId: string) =>
    request<any>(`/command-prompts/${promptId}/recommend-agent`, { method: 'POST' }),

  // ─── AI Operator: prompt versions, evals, routing, costs (Phase 3) ─────
  getPromptVersions: (promptId: string) =>
    request<any[]>(`/prompts/${promptId}/versions`),
  getPromptVersion: (promptId: string, version: number) =>
    request<any>(`/prompts/${promptId}/versions/${version}`),
  getEvalDatasets: () =>
    request<any[]>('/eval-datasets'),
  createEvalDataset: (data: { name: string; project_id?: string; prompt_id?: string; description?: string }) =>
    request<any>('/eval-datasets', { method: 'POST', body: JSON.stringify(data) }),
  getEvalDataset: (id: string) =>
    request<any>(`/eval-datasets/${id}`),
  deleteEvalDataset: (id: string) =>
    request<any>(`/eval-datasets/${id}`, { method: 'DELETE' }),
  createEvalCase: (datasetId: string, data: { input_md: string; expected_md?: string; grader?: string }) =>
    request<any>(`/eval-datasets/${datasetId}/cases`, { method: 'POST', body: JSON.stringify(data) }),
  deleteEvalCase: (id: string) =>
    request<any>(`/eval-cases/${id}`, { method: 'DELETE' }),
  createEvalRun: (datasetId: string, data?: { prompt_id?: string; model?: string }) =>
    request<any>(`/eval-datasets/${datasetId}/runs`, { method: 'POST', body: JSON.stringify(data || {}) }),
  getEvalRun: (id: string) =>
    request<any>(`/eval-runs/${id}`),
  gradeEvalResult: (id: string, data: { passed?: boolean | null; score?: number; output_md?: string; notes?: string }) =>
    request<any>(`/eval-results/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  getEvalHealth: () =>
    request<any[]>('/eval-health'),
  getModelRoutes: () =>
    request<{ routes: any[]; observed_features: any[] }>('/model-routes'),
  saveModelRoute: (feature: string, data: { model: string; fallback_model?: string; max_cost_usd_per_call?: number; notes?: string }) =>
    request<any>(`/model-routes/${encodeURIComponent(feature)}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteModelRoute: (feature: string) =>
    request<any>(`/model-routes/${encodeURIComponent(feature)}`, { method: 'DELETE' }),
  getAiCostSummary: (params?: { group?: 'feature' | 'project' | 'model'; days?: number }) => {
    const qs = new URLSearchParams();
    if (params?.group) qs.set('group', params.group);
    if (params?.days) qs.set('days', String(params.days));
    const q = qs.toString();
    return request<any>(`/ai-costs/summary${q ? `?${q}` : ''}`);
  },

  // ─── Inventor (Phase 3) ─────────────────────────────────────────────────
  promoteProject: (id: string, to_status: 'exploring' | 'building') =>
    request<any>(`/projects/${id}/promote`, { method: 'POST', body: JSON.stringify({ to_status }) }),

  // ─── CEO (Phase 4) ──────────────────────────────────────────────────────
  getCeoPortfolio: () => request<any[]>('/ceo/portfolio'),
  getCeoGaps: () => request<any[]>('/ceo/gaps'),
  getWeeklyFocus: () => request<any>('/ceo/weekly-focus'),
  setWeeklyFocus: (data: { text: string; project_id?: string | null }) =>
    request<any>('/ceo/weekly-focus', { method: 'PUT', body: JSON.stringify(data) }),
  getGoals: () => request<any[]>('/goals'),
  createGoal: (data: { title: string; description?: string; target_date?: string; project_id?: string }) =>
    request<any>('/goals', { method: 'POST', body: JSON.stringify(data) }),
  updateGoal: (id: string, data: any) =>
    request<any>(`/goals/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteGoal: (id: string) =>
    request<any>(`/goals/${id}`, { method: 'DELETE' }),
  createMilestone: (goalId: string, data: { title: string; due_date?: string }) =>
    request<any>(`/goals/${goalId}/milestones`, { method: 'POST', body: JSON.stringify(data) }),
  updateMilestone: (id: string, data: { status?: string; title?: string; due_date?: string }) =>
    request<any>(`/milestones/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  getIngestTasks: (status?: string) =>
    request<any[]>(`/ingest-tasks${status ? `?status=${status}` : ''}`),
  updateIngestTask: (id: string, status: 'pending' | 'ingested' | 'dismissed') =>
    request<any>(`/ingest-tasks/${id}`, { method: 'PUT', body: JSON.stringify({ status }) }),

  // ─── Publisher (Phase 4) ────────────────────────────────────────────────
  getGrowthTracks: () => request<any[]>('/growth-tracks'),
  getGrowthTrack: (projectId: string) =>
    request<any>(`/projects/${projectId}/growth-track`),
  createGrowthTrack: (projectId: string) =>
    request<any>(`/projects/${projectId}/growth-track`, { method: 'POST', body: '{}' }),
  updateGrowthTrack: (id: string, data: any) =>
    request<any>(`/growth-tracks/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  getTrackContent: (trackId: string, params?: { from?: string; to?: string }) => {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    const q = qs.toString();
    return request<any[]>(`/growth-tracks/${trackId}/content${q ? `?${q}` : ''}`);
  },
  createContentItem: (trackId: string, data: { title: string; body_md?: string; channel?: string; status?: string; scheduled_for?: string }) =>
    request<any>(`/growth-tracks/${trackId}/content`, { method: 'POST', body: JSON.stringify(data) }),
  updateContentItem: (id: string, data: any) =>
    request<any>(`/content-items/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteContentItem: (id: string) =>
    request<any>(`/content-items/${id}`, { method: 'DELETE' }),
  getTrackPartners: (trackId: string) =>
    request<any[]>(`/growth-tracks/${trackId}/partners`),
  createPartner: (trackId: string, data: { name: string; contact?: string; stage?: string; notes_md?: string }) =>
    request<any>(`/growth-tracks/${trackId}/partners`, { method: 'POST', body: JSON.stringify(data) }),
  updatePartner: (id: string, data: any) =>
    request<any>(`/design-partners/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deletePartner: (id: string) =>
    request<any>(`/design-partners/${id}`, { method: 'DELETE' }),
  getPublisherNextUp: () =>
    request<{ next_content: any[]; next_steps: any[] }>('/publisher/next-up'),

  // ─── Investor (Phase 5) ─────────────────────────────────────────────────
  getProjectPitchPacks: (projectId: string) =>
    request<any[]>(`/projects/${projectId}/pitch-packs`),
  createPitchPack: (projectId: string, audience?: 'vc' | 'internal' | 'enterprise') =>
    request<any>(`/projects/${projectId}/pitch-packs`, { method: 'POST', body: JSON.stringify({ audience }) }),
  getPitchPack: (id: string) =>
    request<any>(`/pitch-packs/${id}`),
  updatePitchPack: (id: string, data: any) =>
    request<any>(`/pitch-packs/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  archivePitchPack: (id: string) =>
    request<any>(`/pitch-packs/${id}`, { method: 'DELETE' }),
  getPitchReadiness: () =>
    request<any[]>('/pitch-readiness'),
  bootstrapPitchPacks: () =>
    request<{ created: number; skipped: number }>('/pitch-packs/bootstrap', { method: 'POST', body: '{}' }),

  // ─── Deckle interactive decks (migration 0084) ───────────────────────────
  // No deck `token` crosses this boundary — it is Deckle's update credential and
  // stays server-side; regeneration re-publishes on the server.
  getProjectDeckleDecks: (projectId: string) =>
    request<DeckleDeck[]>(`/projects/${projectId}/deckle-decks`),
  publishPitchPackDeck: (packId: string, visibility?: 'public' | 'private') =>
    request<DeckleDeck>(`/pitch-packs/${packId}/deckle`, { method: 'POST', body: JSON.stringify({ visibility }) }),
  getDeckleDeckQuestions: (deckId: string, openOnly = false) =>
    request<DeckleDeckQuestion[]>(`/deckle-decks/${deckId}/questions${openOnly ? '?open=1' : ''}`),
  refreshDeckleDeckQuestions: (deckId: string) =>
    request<{ pulled: number; unanswered: number }>(`/deckle-decks/${deckId}/questions/refresh`, { method: 'POST', body: '{}' }),
  getBoardMeetingDeck: (meetingId: string) =>
    request<DeckleDeck>(`/board/meetings/${meetingId}/deckle`),
  publishBoardMeetingDeck: (meetingId: string) =>
    request<DeckleDeck>(`/board/meetings/${meetingId}/deckle`, { method: 'POST', body: '{}' }),

  // ─── Settings key/value (generic — any backend implementing these works) ──
  getSettings: () =>
    request<any[]>('/settings'),
  updateSetting: (key: string, value: string) =>
    request<any>('/settings', { method: 'PUT', body: JSON.stringify({ key, value }) }),
};

// Scanner API (runs on the local terminal server)
// Default terminal-server URL: same host the UI is served from, port 3000,
// ws:// on http pages and wss:// on https pages (mixed-content rules). A
// user-configured Settings → terminal_url always wins over this guess.
export function defaultTerminalUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.hostname}:3000`;
}
const DEFAULT_TERMINAL_URL = defaultTerminalUrl();

async function getTerminalHttpUrl(): Promise<string> {
  try {
    const res = await fetch('/api/settings');
    if (res.ok) {
      const settings = await res.json();
      const urlSetting = settings.find((s: any) => s.key === 'terminal_url');
      const wsUrl = urlSetting?.value || DEFAULT_TERMINAL_URL;
      return wsUrl.replace(/^ws(s?):\/\//, 'http$1://');
    }
  } catch { /* fallback */ }
  return defaultTerminalUrl().replace(/^ws(s?):\/\//, 'http$1://');
}

// Cache the resolved URL to avoid fetching settings on every call
let _terminalHttpUrl: string | null = null;
async function terminalHttpUrl(): Promise<string> {
  if (!_terminalHttpUrl) {
    _terminalHttpUrl = await getTerminalHttpUrl();
  }
  return _terminalHttpUrl;
}

// Call this after saving settings to refresh the cached URL
export function clearTerminalUrlCache() {
  _terminalHttpUrl = null;
}

async function scannerRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const baseUrl = await terminalHttpUrl();
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json', ...options?.headers },
    ...options,
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(error.error || res.statusText);
  }
  return res.json();
}

export const scanner = {
  // Two-step scan: terminal server reads files → browser sends to API
  scanProject: async (projectId: string, localDirectory: string) => {
    // Step 1: Terminal server reads local files
    const localResult = await scannerRequest<any>('/scan-dir', {
      method: 'POST',
      body: JSON.stringify({ directory: localDirectory }),
    });
    if (localResult.error) throw new Error(localResult.error);
    // Step 2: Browser sends files to Cloudflare API (has auth cookie)
    const apiResult = await request<any>(`/projects/${projectId}/local-specs`, {
      method: 'POST',
      body: JSON.stringify({ specs: localResult.specs }),
    });
    return { ...apiResult, files_found: localResult.files_found, directory: localResult.directory };
  },
  scanAll: async () => {
    // Get all projects from API, then scan each that has a local_directory
    const projects = await request<any[]>('/projects');
    const results = [];
    for (const p of projects) {
      if (p.local_directory) {
        try {
          const result = await scanner.scanProject(p.id, p.local_directory);
          results.push({ project: p.name, ...result });
        } catch { /* skip failures */ }
      }
    }
    return { scanned: results.length, results };
  },
  discover: (root: string) =>
    scannerRequest<any>('/discover-dirs', {
      method: 'POST',
      body: JSON.stringify({ root }),
    }),
  importProject: async (root: string, dirName: string) => {
    const fullPath = `${root}/${dirName}`;
    const slug = dirName.toLowerCase().replace(/[^\w-]/g, '-').replace(/-+/g, '-');
    const name = dirName.replace(/[-_]/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase());
    // Read files locally
    const localResult = await scannerRequest<any>('/scan-dir', {
      method: 'POST',
      body: JSON.stringify({ directory: fullPath }),
    });
    const specFile = localResult.specs?.find((f: any) =>
      /^(readme|spec|specification|design|overview|project)/i.test(f.file_name)
    ) || localResult.specs?.[0];
    // Create project via API
    const project = await request<any>('/projects', {
      method: 'POST',
      body: JSON.stringify({
        name,
        slug,
        tagline: specFile ? specFile.content.split('\n').find((l: string) => l.trim() && !l.startsWith('#'))?.trim().substring(0, 100) : null,
      }),
    });
    if ((project as any).error) return project;
    // Set local directory + spec
    await request<any>(`/projects/${project.id}`, {
      method: 'PUT',
      body: JSON.stringify({ local_directory: fullPath }),
    });
    if (specFile) {
      await request<any>(`/projects/${project.id}`, {
        method: 'PUT',
        body: JSON.stringify({ spec_md: specFile.content }),
      });
    }
    // Sync files
    if (localResult.specs?.length) {
      await request<any>(`/projects/${project.id}/local-specs`, {
        method: 'POST',
        body: JSON.stringify({ specs: localResult.specs }),
      });
    }
    return { imported: name, id: project.id, slug, files: localResult.files_found };
  },
  health: () =>
    scannerRequest<any>('/health').catch(() => null),
};

export const terminal = {
  getSessions: () =>
    scannerRequest<any[]>('/sessions'),
  createSession: (slug: string, cwd: string) =>
    scannerRequest<any>('/sessions', { method: 'POST', body: JSON.stringify({ slug, cwd }) }),
  killSession: (slug: string) =>
    scannerRequest<any>(`/sessions/${encodeURIComponent(slug)}`, { method: 'DELETE' }),
  killAgentSession: (slug: string) =>
    scannerRequest<any>(`/sessions/${encodeURIComponent(slug)}?type=agent`, { method: 'DELETE' }),
};

export const heartbeatApi = {
  getStatus: () =>
    scannerRequest<any>('/heartbeat'),
  configure: (config: { enabled?: boolean; intervalMs?: number }) =>
    scannerRequest<any>('/heartbeat/config', { method: 'POST', body: JSON.stringify(config) }),
  pushQueue: (prompts: any[]) =>
    scannerRequest<any>('/heartbeat/queue', { method: 'POST', body: JSON.stringify({ prompts }) }),
  drainExecuted: () =>
    scannerRequest<any>('/heartbeat/executed'),
  clearExecuting: (slug: string) =>
    scannerRequest<any>('/heartbeat/clear-executing', { method: 'POST', body: JSON.stringify({ slug }) }),
  drainCompletedRuns: () =>
    scannerRequest<any>('/heartbeat/completed-runs'),
};

// ─── Multi-user: auth, users, project access ───────────────
export const authApi = {
  // Session / profile
  check: () => fetch('/api/auth/check').then(r => r.json()),
  login: (email: string, password: string) =>
    fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }),
  logout: () => fetch('/api/auth/logout', { method: 'POST' }),
  getMe: () => request<any>('/me'),
  updateMe: (data: { name?: string; password?: string; currentPassword?: string }) =>
    request<any>('/me', { method: 'PUT', body: JSON.stringify(data) }),

  // User administration (superuser)
  listUsers: () => request<any[]>('/users'),
  createUser: (data: { email: string; name?: string; password: string; role?: string }) =>
    request<any>('/users', { method: 'POST', body: JSON.stringify(data) }),
  updateUser: (id: string, data: any) =>
    request<any>(`/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteUser: (id: string) =>
    request<any>(`/users/${id}`, { method: 'DELETE' }),

  // Per-user access matrix
  getUserAccess: (id: string) => request<any[]>(`/users/${id}/access`),
  setUserAccess: (id: string, projectId: string, access_level: string) =>
    request<any>(`/users/${id}/access/${projectId}`, { method: 'PUT', body: JSON.stringify({ access_level }) }),

  // Short-lived ticket to open a guardrailed (restricted) web-terminal session.
  getWebTerminalTicket: (projectId: string) =>
    request<{ ticket: string; slug: string; cwd: string; exp: number }>(`/projects/${projectId}/web-terminal/ticket`),

  // Read-only, off-LAN preview of the project's live terminal (relayed via the
  // fleet agent through Cloudflare). Poll this; no WebSocket / LAN access needed.
  getTerminalSnapshot: (projectId: string) =>
    request<{ content: string | null; machine_id?: string; session?: string; captured_at: string | null; updated_at?: string }>(
      `/projects/${projectId}/terminal-snapshot`
    ),

  // Queue "send prompt" input for the fleet agent to type into the live session.
  sendTerminalInput: (projectId: string, text: string, submit_enter = true) =>
    request<{ ok: boolean; id: string }>(`/projects/${projectId}/terminal-input`, {
      method: 'POST',
      body: JSON.stringify({ text, submit_enter }),
    }),

  // Queue a control signal (Ctrl+C / Terminate) for the agent to apply to the live session.
  sendTerminalControl: (projectId: string, control: 'ctrl-c' | 'terminate') =>
    request<{ ok: boolean; id: string }>(`/projects/${projectId}/terminal-input`, {
      method: 'POST',
      body: JSON.stringify({ control }),
    }),

  // Commit-graph (jj + git) for the project's checkout on its Execution Target
  // machine. Polling marks a refresh; the fleet agent fills in the content.
  getVcsGraph: (projectId: string) =>
    request<{ content: string | null; commits: VcsCommit[]; error: string | null; machine_id: string | null; updated_at: string | null; pending: boolean; has_online_machine: boolean }>(
      `/projects/${projectId}/vcs-graph`
    ),

  // Save the project's current working state and push it to the remote, using jj.
  // Runs on the given target machine (the project's Execution Target / the machine
  // whose terminal you're viewing) so it captures the machine with the latest code.
  createSnapshot: (projectId: string, targetMachineId?: string) =>
    request<{ ok: boolean; id: string }>(`/projects/${projectId}/terminal-input`, {
      method: 'POST',
      body: JSON.stringify({ control: 'snapshot', target_machine_id: targetMachineId || undefined }),
    }),

  // Granular component / section access
  getMyAccess: () => request<any>('/me/access'),
  getAccessConfig: (id: string) => request<any>(`/users/${id}/access-config`),
  // Operator modes (D21): persona assignment + granular catalog denials.
  getUserModes: (id: string) =>
    request<{ modes: string[]; catalog_hidden: string[] }>(`/users/${id}/modes`),
  setUserModes: (id: string, modes: string[]) =>
    request<any>(`/users/${id}/modes`, { method: 'PUT', body: JSON.stringify({ modes }) }),
  setUserCatalogAccess: (id: string, component_id: string, visible: boolean) =>
    request<any>(`/users/${id}/catalog-access`, { method: 'PUT', body: JSON.stringify({ component_id, visible }) }),
  setUserComponent: (id: string, project_id: string, component: string, visible: boolean) =>
    request<any>(`/users/${id}/components`, { method: 'PUT', body: JSON.stringify({ project_id, component, visible }) }),
  setUserSection: (id: string, section: string, visible: boolean) =>
    request<any>(`/users/${id}/sections`, { method: 'PUT', body: JSON.stringify({ section, visible }) }),

  // Project members
  getMembers: (projectId: string) => request<any>(`/projects/${projectId}/members`),
  addMember: (projectId: string, data: { user_id?: string; email?: string; access_level: string }) =>
    request<any>(`/projects/${projectId}/members`, { method: 'POST', body: JSON.stringify(data) }),
  updateMember: (projectId: string, userId: string, access_level: string) =>
    request<any>(`/projects/${projectId}/members/${userId}`, { method: 'PUT', body: JSON.stringify({ access_level }) }),
  removeMember: (projectId: string, userId: string) =>
    request<any>(`/projects/${projectId}/members/${userId}`, { method: 'DELETE' }),
  setMemberComponent: (projectId: string, userId: string, component: string, visible: boolean) =>
    request<any>(`/projects/${projectId}/members/${userId}/components`, { method: 'PUT', body: JSON.stringify({ component, visible }) }),

  // Invitations
  listInvitations: (projectId: string) => request<any[]>(`/projects/${projectId}/invitations`),
  invite: (projectId: string, email: string, access_level: string) =>
    request<any>(`/projects/${projectId}/invitations`, { method: 'POST', body: JSON.stringify({ email, access_level }) }),
  revokeInvitation: (projectId: string, invitationId: string) =>
    request<any>(`/projects/${projectId}/invitations/${invitationId}`, { method: 'DELETE' }),
  myInvitations: () => request<any[]>('/me/invitations'),
  acceptInvitation: (id: string) => request<any>(`/invitations/${id}/accept`, { method: 'POST' }),
  declineInvitation: (id: string) => request<any>(`/invitations/${id}/decline`, { method: 'POST' }),
};

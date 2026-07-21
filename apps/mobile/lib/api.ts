import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = 'marshal_api_token';
const SERVER_KEY = 'marshal_server_url';
const DEFAULT_SERVER = 'http://localhost:8787';

export async function getServerUrl(): Promise<string> {
  return (await SecureStore.getItemAsync(SERVER_KEY)) || DEFAULT_SERVER;
}

export async function setServerUrl(url: string): Promise<void> {
  await SecureStore.setItemAsync(SERVER_KEY, url.replace(/\/$/, ''));
}

export async function getToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function setToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function clearToken(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const [serverUrl, token] = await Promise.all([getServerUrl(), getToken()]);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options?.headers as Record<string, string> || {}),
  };
  const res = await fetch(`${serverUrl}/api${path}`, { ...options, headers });
  if (res.status === 401) {
    throw new Error('UNAUTHORIZED');
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || res.statusText);
  }
  return res.json();
}

export const api = {
  // Auth
  verifyToken: () => request<{ valid: boolean }>('/auth/verify', { method: 'POST' }),

  // Version check
  getVersion: () => request<{ api_version: string; min_app_version: string; features: string[] }>('/mobile/version'),

  // Today bundle
  getToday: () => request<{
    focus_tasks: any[];
    projects: any[];
    next_actions: any[];
    latest_checkin: any;
    coach_messages: any[];
    date: string;
  }>('/mobile/today'),

  // Tasks
  getProjectTasks: (projectId: string) => request<any[]>(`/mobile/projects/${projectId}/tasks`),
  createTask: (projectId: string, data: { title: string; description?: string; priority?: string; due_date?: string }) =>
    request<any>(`/mobile/projects/${projectId}/tasks`, { method: 'POST', body: JSON.stringify(data) }),
  updateTask: (taskId: string, data: { status?: string; title?: string; priority?: string }) =>
    request<any>(`/mobile/tasks/${taskId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteTask: (taskId: string) =>
    request<any>(`/tasks/${taskId}`, { method: 'DELETE' }),

  // Today's tasks (date-based)
  getTodayTasks: () => request<{
    todayTasks?: any[]; tomorrowTasks?: any[]; overdueTasks?: any[];
    upcomingTasks?: any[]; recentTasks?: any[]; backlogTasks?: any[]; [k: string]: any;
  }>('/dashboard/today-tasks'),

  // Notes
  getProjectNotes: (projectId: string) => request<any[]>(`/mobile/projects/${projectId}/notes`),
  createNote: (projectId: string, data: { content: string; note_type?: string; source_url?: string }) =>
    request<any>(`/mobile/projects/${projectId}/notes`, { method: 'POST', body: JSON.stringify(data) }),

  // Attachments
  uploadAttachment: (projectId: string, data: { file_name: string; mime_type: string; data: string; source: string }) =>
    request<any>(`/mobile/projects/${projectId}/attachments`, { method: 'POST', body: JSON.stringify(data) }),

  // Inbox
  getInbox: () =>
    request<any[]>('/inbox'),
  getInboxCount: () =>
    request<any>('/inbox/count'),
  captureInbox: (content: string, content_type?: string, due_date?: string, audio_data?: string) =>
    request<any>('/mobile/inbox', { method: 'POST', body: JSON.stringify({ content, content_type, due_date, audio_data }) }),
  captureVoiceInbox: (audio_base64: string, due_date?: string, project_id?: string) =>
    request<any>('/inbox/voice', { method: 'POST', body: JSON.stringify({ audio_base64, due_date, project_id }) }),
  processInbox: (id: string, data: { action: string; project_id?: string; due_date?: string }) =>
    request<any>(`/inbox/${id}/process`, { method: 'PUT', body: JSON.stringify(data) }),
  updateInbox: (id: string, data: { content?: string; transcription?: string }) =>
    request<any>(`/inbox/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteInbox: (id: string) =>
    request<any>(`/inbox/${id}`, { method: 'DELETE' }),

  // Transcription
  transcribeAudio: (audio_base64: string) =>
    request<{ transcription: string }>('/transcribe', { method: 'POST', body: JSON.stringify({ audio_base64 }) }),
  transcribeAttachment: (id: string) =>
    request<any>(`/attachments/${id}/transcribe`, { method: 'POST' }),
  voiceToTask: (projectId: string, audio_base64: string) =>
    request<any>(`/projects/${projectId}/tasks/voice`, { method: 'POST', body: JSON.stringify({ audio_base64 }) }),

  // Command Prompts
  getProjectPrompts: (projectId: string) =>
    request<any[]>(`/projects/${projectId}/command-prompts`),
  getAllPrompts: () =>
    request<any[]>('/command-prompts'),
  generatePrompt: (projectId: string, task_ids: string[]) =>
    request<any>(`/projects/${projectId}/command-prompt`, { method: 'POST', body: JSON.stringify({ task_ids }) }),
  // Code-aware generation: runs the project's prompt-agent in the repo using the
  // project's selected provider (no Anthropic API call). Async — the prompt lands
  // in the Command Centre when the agent finishes.
  generatePromptFromCode: (projectId: string, task_ids: string[]) =>
    request<any>(`/projects/${projectId}/command-prompt/from-code`, { method: 'POST', body: JSON.stringify({ task_ids }) }),
  updatePrompt: (id: string, data: any) =>
    request<any>(`/command-prompts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  createPrompt: (projectId: string, data: { title: string; prompt_md: string }) =>
    request<any>(`/projects/${projectId}/command-prompts`, { method: 'POST', body: JSON.stringify(data) }),

  // Fleet: Machines & Execution
  getMachines: () =>
    request<any[]>('/machines'),
  queueExecution: (data: { project_id: string; prompt_id: string; target_machine_id: string }) =>
    request<any>('/execution-queue', { method: 'POST', body: JSON.stringify(data) }),
  getExecutionQueue: (projectId?: string) => {
    const qs = projectId ? `?project_id=${projectId}` : '';
    return request<any[]>(`/execution-queue${qs}`);
  },

  // Focus areas & Focus Board
  getFocusAreas: () =>
    request<any[]>('/focus-areas'),
  createFocusArea: (data: { name: string; color?: string }) =>
    request<any>('/focus-areas', { method: 'POST', body: JSON.stringify(data) }),
  updateFocusArea: (id: string, data: { name?: string; color?: string }) =>
    request<any>(`/focus-areas/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteFocusArea: (id: string) =>
    request<any>(`/focus-areas/${id}`, { method: 'DELETE' }),
  getFocusBoard: () =>
    request<{ areas: any[]; tasks: any[]; inboxItems: any[] }>('/focus-board'),
  setTaskFocusArea: (taskId: string, focusAreaId: string | null) =>
    request<any>(`/tasks/${taskId}/focus-area`, { method: 'PUT', body: JSON.stringify({ focus_area_id: focusAreaId }) }),
  setInboxFocusArea: (itemId: string, focusAreaId: string | null) =>
    request<any>(`/inbox/${itemId}/focus-area`, { method: 'PUT', body: JSON.stringify({ focus_area_id: focusAreaId }) }),

  // Board — Chairman chat
  getChairmanMessages: (limit = 200) =>
    request<any[]>(`/chairman/messages?limit=${limit}`),
  sendChairmanMessage: (content: string, source: string = 'user') =>
    request<any>('/chairman/messages', { method: 'POST', body: JSON.stringify({ content, source }) }),
  clearChairmanMessages: () =>
    request<any>('/chairman/messages', { method: 'DELETE' }),

  // Board — agent roster (for the call member picker)
  getBoardAgents: () =>
    request<any[]>('/board/agents'),

  // Fleet terminal approvals — Claude Code sessions waiting on an interactive
  // dialog. Answering queues the keystroke; the fleet agent injects it ~5s later.
  getTerminalApprovals: () =>
    request<any[]>('/terminal-approvals'),
  answerTerminalApproval: (id: string, answer: string, answer_label?: string) =>
    request<any>(`/terminal-approvals/${id}/answer`, { method: 'POST', body: JSON.stringify({ answer, answer_label }) }),

  // Board — Meetings
  getBoardMeetings: () =>
    request<any[]>('/board/meetings'),
  getBoardMeeting: (id: string) =>
    request<any>(`/board/meetings/${id}`),

  // Project workflow (automation flags + audit log) — for the live flow map
  getWorkflow: (projectId: string) =>
    request<{
      wf_auto_task_to_prompt?: number; wf_auto_merge_similar?: number;
      wf_auto_approve_prompts?: number; wf_auto_deploy?: number; wf_deploy_keyword?: string;
    }>(`/projects/${projectId}/workflow`),
  getWorkflowLog: (projectId: string) =>
    request<any[]>(`/projects/${projectId}/workflow-log`),
  getProjectActivity: (projectId: string, limit = 30) =>
    request<any[]>(`/projects/${projectId}/activity?limit=${limit}`),

  // Agent runs — live executions for the flow map
  getAgentRuns: (params?: { project_id?: string; status?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.project_id) qs.set('project_id', params.project_id);
    if (params?.status) qs.set('status', params.status);
    if (params?.limit) qs.set('limit', String(params.limit));
    const s = qs.toString();
    return request<any[]>(`/agent-runs${s ? `?${s}` : ''}`);
  },

  // Settings
  getSetting: (key: string) =>
    request<any>(`/settings?key=${key}`).catch(() => null),

  // Current user access profile — role, assigned operator modes (personas),
  // per-user hidden catalog components. Drives the mobile mode system.
  getMyAccess: () =>
    request<{ role: string | null; modes?: string[]; catalog_hidden?: string[] }>('/me/access'),
};

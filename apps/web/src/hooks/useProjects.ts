import { useQuery, useMutation, useQueryClient, UseQueryResult } from '@tanstack/react-query';
import { api, scanner, heartbeatApi } from '../lib/api';

export function useDashboard() {
  return useQuery({
    queryKey: ['dashboard'],
    queryFn: api.getDashboardSummary,
  });
}

export function useTodayTasks() {
  return useQuery({
    queryKey: ['today-tasks'],
    queryFn: api.getTodayTasks,
  });
}

export function useProject(slug: string) {
  return useQuery({
    queryKey: ['project', slug],
    queryFn: () => api.getProject(slug),
    enabled: !!slug,
  });
}

export function useTasks(projectId: string) {
  return useQuery({
    queryKey: ['tasks', projectId],
    queryFn: () => api.getTasks(projectId),
    enabled: !!projectId,
  });
}

export function useTasksWithChildren(projectId: string) {
  return useQuery({
    queryKey: ['tasks-with-children', projectId],
    queryFn: () => api.getTasksWithChildren(projectId),
    enabled: !!projectId,
  });
}

export function useNotes(projectId: string) {
  return useQuery({
    queryKey: ['notes', projectId],
    queryFn: () => api.getNotes(projectId),
    enabled: !!projectId,
  });
}

export function useActivity(projectId: string) {
  return useQuery({
    queryKey: ['activity', projectId],
    queryFn: () => api.getActivity(projectId),
    enabled: !!projectId,
  });
}

export function useReadme(projectId: string) {
  return useQuery({
    queryKey: ['readme', projectId],
    queryFn: () => api.getReadme(projectId),
    enabled: !!projectId,
    // While the prompt agent is generating/writing the README, poll so the UI
    // reflects progress and completion without a manual refresh.
    refetchInterval: (query) => (query.state.data?.in_progress ? 8000 : false),
  });
}

export function useGenerateReadme() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.generateReadme(projectId),
    onSuccess: (_data, projectId) => {
      qc.invalidateQueries({ queryKey: ['readme', projectId] });
      qc.invalidateQueries({ queryKey: ['project'] });
      qc.invalidateQueries({ queryKey: ['activity', projectId] });
    },
  });
}

export function useSpecStatus(projectId: string) {
  return useQuery({
    queryKey: ['spec-status', projectId],
    queryFn: () => api.getSpecStatus(projectId),
    enabled: !!projectId,
    // Poll while the prompt agent is generating SPEC.md, like useReadme.
    refetchInterval: (query) => (query.state.data?.in_progress ? 8000 : false),
  });
}

export function useGenerateSpec() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.generateSpec(projectId),
    onSuccess: (_data, projectId) => {
      qc.invalidateQueries({ queryKey: ['spec-status', projectId] });
      qc.invalidateQueries({ queryKey: ['project'] });
      qc.invalidateQueries({ queryKey: ['activity', projectId] });
    },
  });
}

export function useSyncToIdeation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, comprehensive }: { projectId: string; comprehensive?: boolean }) =>
      comprehensive ? api.syncToIdeationComprehensive(projectId) : api.syncToIdeation(projectId),
    onSuccess: (_data, { projectId }) => {
      qc.invalidateQueries({ queryKey: ['activity', projectId] });
    },
  });
}

export function useSyncAllToIdeation() {
  return useMutation({
    mutationFn: () => api.syncAllToIdeation(),
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createProject,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useUpdateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateProject(id, data),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['project'] });
    },
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteProject,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useCreateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, ...data }: any) => api.createTask(projectId, data),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ['tasks', variables.projectId] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useVoiceToTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, audio_base64 }: { projectId: string; audio_base64: string }) =>
      api.voiceToTask(projectId, audio_base64),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ['tasks', variables.projectId] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useUpdateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateTask(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['tasks-with-children'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['today-tasks'] });
      qc.invalidateQueries({ queryKey: ['focus-today'] });
      qc.invalidateQueries({ queryKey: ['focus-board'] });
      qc.invalidateQueries({ queryKey: ['completed-today'] });
      qc.invalidateQueries({ queryKey: ['action-plan'] });
      qc.invalidateQueries({ queryKey: ['streak'] });
    },
  });
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteTask,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['tasks-with-children'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useCreateNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, ...data }: any) => api.createNote(projectId, data),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ['notes', variables.projectId] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useUpdateNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, content }: { id: string; content: string }) => api.updateNote(id, content),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notes'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useDeleteNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteNote,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notes'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useConvertNoteToTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ noteId, due_date }: { noteId: string; due_date?: string }) =>
      api.convertNoteToTask(noteId, due_date),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notes'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['today-tasks'] });
    },
  });
}

// Local specs
export function useLocalSpecs(projectId: string) {
  return useQuery({
    queryKey: ['local-specs', projectId],
    queryFn: () => api.getLocalSpecs(projectId),
    enabled: !!projectId,
  });
}

export function useScanProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, localDirectory }: { projectId: string; localDirectory: string }) =>
      scanner.scanProject(projectId, localDirectory),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['local-specs'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['project'] });
    },
  });
}

export function useScanAll() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => scanner.scanAll(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['local-specs'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useDiscover() {
  return useMutation({
    mutationFn: (root: string) => scanner.discover(root),
  });
}

export function useImportProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ root, dirName }: { root: string; dirName: string }) =>
      scanner.importProject(root, dirName),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

// Attachments
export function useAttachments(projectId: string) {
  return useQuery({
    queryKey: ['attachments', projectId],
    queryFn: () => api.getAttachments(projectId),
    enabled: !!projectId,
  });
}

export function useUploadAttachment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, ...data }: { projectId: string; file_name: string; mime_type: string; data: string; source: string }) =>
      api.uploadAttachment(projectId, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attachments'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useDeleteAttachment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteAttachment,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attachments'] });
    },
  });
}

export function useTranscribeAttachment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.transcribeAttachment,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attachments'] });
    },
  });
}

// AI Analysis
export function useAiSummarize() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.aiSummarize(projectId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['project'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useAiResearch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.aiResearch(projectId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['project'] });
      qc.invalidateQueries({ queryKey: ['notes'] });
      qc.invalidateQueries({ queryKey: ['activity'] });
    },
  });
}

export function useScannerHealth() {
  return useQuery({
    queryKey: ['scanner-health'],
    queryFn: () => scanner.health(),
    refetchInterval: 10000,
    retry: false,
  });
}

// ─── Action Plans ────────────────────────────────────────

export function useActionPlans(projectId: string) {
  return useQuery({
    queryKey: ['action-plans', projectId],
    queryFn: () => api.getActionPlans(projectId),
    enabled: !!projectId,
  });
}

export function useActionPlan(planId: string) {
  return useQuery({
    queryKey: ['action-plan', planId],
    queryFn: () => api.getActionPlan(planId),
    enabled: !!planId,
  });
}

export function useDeleteActionPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteActionPlan,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['action-plans'] });
      qc.invalidateQueries({ queryKey: ['action-plan'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useDeleteActionPlanPhase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteActionPlanPhase,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['action-plan'] });
      qc.invalidateQueries({ queryKey: ['action-plans'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
}

export function useGenerateActionPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, ...data }: any) => api.generateActionPlan(projectId, data),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ['action-plans', variables.projectId] });
      qc.invalidateQueries({ queryKey: ['tasks', variables.projectId] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

// Generate the plan from the project's code via the prompt agent (no paid API).
export function useGenerateActionPlanFromCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, ...data }: any) => api.generateActionPlanFromCode(projectId, data),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ['action-plan-gen-status', variables.projectId] });
    },
  });
}

// Poll the status of an in-flight "from code" generation so the UI can show
// progress and refetch the new plan on completion. Mirrors useReadme.
export function useActionPlanGenStatus(projectId: string) {
  return useQuery({
    queryKey: ['action-plan-gen-status', projectId],
    queryFn: () => api.getActionPlanGenStatus(projectId),
    enabled: !!projectId,
    refetchInterval: (query) => (query.state.data?.in_progress ? 5000 : false),
  });
}

// New plan model: ordered chain of single-run prompts, generated by the agent.
export function useGeneratePlanFromCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, task_ids }: { projectId: string; task_ids: string[] }) =>
      api.generatePlanFromCode(projectId, task_ids),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ['plan-gen-status', variables.projectId] });
    },
  });
}

export function usePlanGenStatus(projectId: string) {
  return useQuery({
    queryKey: ['plan-gen-status', projectId],
    queryFn: () => api.getPlanGenStatus(projectId),
    enabled: !!projectId,
    refetchInterval: (query) => (query.state.data?.in_progress ? 5000 : false),
  });
}

// ─── GTM / Launch plans ──────────────────────────────────

export function useGtmPlan(projectId: string) {
  return useQuery({
    queryKey: ['gtm-plan', projectId],
    queryFn: () => api.getGtmPlan(projectId),
    enabled: !!projectId,
    refetchInterval: (query) => {
      const status = query.state.data?.plan?.status;
      return status === 'generating' || status === 'structuring' ? 5000 : false;
    },
  });
}

export function useGenerateGtmPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.generateGtmPlan(projectId),
    onSuccess: (_, projectId) => {
      qc.invalidateQueries({ queryKey: ['gtm-plan', projectId] });
    },
  });
}

export function useRetryGtmPlan(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (planId: string) => api.retryGtmPlan(planId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gtm-plan', projectId] });
      qc.invalidateQueries({ queryKey: ['tasks', projectId] });
    },
  });
}

export function useDeleteGtmPlan(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ planId, deleteTasks }: { planId: string; deleteTasks: boolean }) =>
      api.deleteGtmPlan(planId, deleteTasks),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gtm-plan', projectId] });
      qc.invalidateQueries({ queryKey: ['tasks', projectId] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useRunActionPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (planId: string) => api.runActionPlan(planId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['action-plan'] });
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
    },
  });
}

export function useStopActionPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (planId: string) => api.stopActionPlan(planId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['action-plan'] });
    },
  });
}

// ─── Daily Focus ─────────────────────────────────────────

// ─── Focus Areas ───────────────────────────────────────────

export function useFocusAreas() {
  return useQuery({
    queryKey: ['focus-areas'],
    queryFn: api.getFocusAreas,
  });
}

export function useFocusBoard() {
  return useQuery({
    queryKey: ['focus-board'],
    queryFn: api.getFocusBoard,
  });
}

export function useCompletedToday() {
  return useQuery({
    queryKey: ['completed-today'],
    queryFn: api.getCompletedToday,
    refetchInterval: 60000,
  });
}

export function useCreateFocusArea() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createFocusArea,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['focus-areas'] });
      qc.invalidateQueries({ queryKey: ['focus-board'] });
    },
  });
}

export function useUpdateFocusArea() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateFocusArea(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['focus-areas'] });
      qc.invalidateQueries({ queryKey: ['focus-board'] });
    },
  });
}

export function useDeleteFocusArea() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteFocusArea,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['focus-areas'] });
      qc.invalidateQueries({ queryKey: ['focus-board'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
}

export function useSetTaskFocusArea() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, focusAreaId }: { taskId: string; focusAreaId: string | null }) =>
      api.setTaskFocusArea(taskId, focusAreaId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['focus-board'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
}

export function useSetInboxFocusArea() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, focusAreaId }: { itemId: string; focusAreaId: string | null }) =>
      api.setInboxFocusArea(itemId, focusAreaId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['focus-board'] });
    },
  });
}

export function useCompleteInboxItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => api.completeInboxItem(itemId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['focus-board'] });
      qc.invalidateQueries({ queryKey: ['inbox'] });
      qc.invalidateQueries({ queryKey: ['inbox-count'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
}

// ─── Daily Focus ───────────────────────────────────────────

export function useFocusToday() {
  return useQuery({
    queryKey: ['focus-today'],
    queryFn: api.getFocusToday,
  });
}

export function useSaveFocusToday() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (taskIds: string[]) => api.saveFocusToday(taskIds),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['focus-today'] });
    },
  });
}

// ─── Inbox ───────────────────────────────────────────────

export function useInbox() {
  return useQuery({
    queryKey: ['inbox'],
    queryFn: api.getInbox,
  });
}

export function useInboxCount() {
  return useQuery({
    queryKey: ['inbox-count'],
    queryFn: api.getInboxCount,
    refetchInterval: 30000,
  });
}

export function useCaptureInbox() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.captureInbox,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inbox'] });
      qc.invalidateQueries({ queryKey: ['inbox-count'] });
      qc.invalidateQueries({ queryKey: ['focus-board'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['completed-today'] });
    },
  });
}

export function useCaptureInboxVoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.captureInboxVoice,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inbox'] });
      qc.invalidateQueries({ queryKey: ['inbox-count'] });
    },
  });
}

export function useTranscribeInbox() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.transcribeInbox,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inbox'] });
    },
  });
}

export function useProcessInbox() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.processInbox(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inbox'] });
      qc.invalidateQueries({ queryKey: ['inbox-count'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['today-tasks'] });
    },
  });
}

// ─── Weekly Review ───────────────────────────────────────

export function useGenerateWeeklyReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.generateWeeklyReview,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['weekly-review'] });
    },
  });
}

export function useLatestReview() {
  return useQuery({
    queryKey: ['weekly-review'],
    queryFn: api.getLatestReview,
  });
}

export function useUpdateReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateReview(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['weekly-review'] });
    },
  });
}

// ─── Dashboard Extras ────────────────────────────────────

export function useNudges() {
  return useQuery({
    queryKey: ['nudges'],
    queryFn: api.getNudges,
  });
}

export function useStreak() {
  return useQuery({
    queryKey: ['streak'],
    queryFn: api.getStreak,
  });
}

// Command Centre
export function useCommandPrompts(projectId: string) {
  return useQuery({
    queryKey: ['command-prompts', projectId],
    queryFn: () => api.getCommandPrompts(projectId),
  });
}

export function useAllCommandPrompts() {
  return useQuery({
    queryKey: ['command-prompts-all'],
    queryFn: api.getAllCommandPrompts,
  });
}

// Live terminal approvals (Revenue tab). Polls so a prompt captured by the fleet
// agent shows up within a few seconds; short refetch since it's time-sensitive.
export function useTerminalApprovals() {
  return useQuery({
    queryKey: ['terminal-approvals'],
    queryFn: api.getTerminalApprovals,
    refetchInterval: 5000,
  });
}

export function useAnswerTerminalApproval() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, answer, answer_label }: { id: string; answer: string; answer_label?: string }) =>
      api.answerTerminalApproval(id, answer, answer_label),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['terminal-approvals'] });
    },
  });
}

export function useCommandPrompt(id: string) {
  return useQuery({
    queryKey: ['command-prompt', id],
    queryFn: () => api.getCommandPrompt(id),
    enabled: !!id,
  });
}

export function useCreateCommandPrompt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, title, prompt_md, agent_provider, agent_model }: { projectId: string; title: string; prompt_md: string; agent_provider?: string; agent_model?: string }) =>
      api.createCommandPrompt(projectId, { title, prompt_md, agent_provider, agent_model }),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ['command-prompts', variables.projectId] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
    },
  });
}

export function useGenerateCommandPrompt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, task_ids }: { projectId: string; task_ids: string[] }) =>
      api.generateCommandPrompt(projectId, task_ids),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ['command-prompts', variables.projectId] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
      qc.invalidateQueries({ queryKey: ['tasks', variables.projectId] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['streak'] });
    },
  });
}

// Generate the prompt from the project's live code via the prompt agent (no paid API).
export function useGenerateCommandPromptFromCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, task_ids }: { projectId: string; task_ids: string[] }) =>
      api.generateCommandPromptFromCode(projectId, task_ids),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ['command-prompt-gen-status', variables.projectId] });
    },
  });
}

// Implement Now: one-click task → prompt → execute → deploy pipeline.
export function useImplementTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, taskId }: { projectId: string; taskId: string }) =>
      api.implementTask(projectId, taskId),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ['tasks', variables.projectId] });
      qc.invalidateQueries({ queryKey: ['command-prompts', variables.projectId] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
      qc.invalidateQueries({ queryKey: ['execution-queue'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

// Poll the status of an in-flight "from code" prompt generation. Mirrors useReadme.
export function useCommandPromptGenStatus(projectId: string) {
  return useQuery({
    queryKey: ['command-prompt-gen-status', projectId],
    queryFn: () => api.getCommandPromptGenStatus(projectId),
    enabled: !!projectId,
    refetchInterval: (query) => (query.state.data?.in_progress ? 5000 : false),
  });
}

export function useUpdateCommandPrompt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateCommandPrompt(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
    },
  });
}

export function useDeleteCommandPrompt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteCommandPrompt,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
    },
  });
}

// ─── Heartbeat ──────────────────────────────────────────────

export function useHeartbeatStatus() {
  return useQuery({
    queryKey: ['heartbeat-status'],
    queryFn: () => heartbeatApi.getStatus(),
    refetchInterval: 5000,
    retry: false,
  });
}

export function useConfigureHeartbeat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (config: { enabled?: boolean; intervalMs?: number }) => heartbeatApi.configure(config),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['heartbeat-status'] });
    },
  });
}

export function useAutoQueue() {
  return useQuery({
    queryKey: ['auto-queue'],
    queryFn: api.getAutoQueue,
    refetchInterval: 30000,
  });
}

// ─── Agent Runs ─────────────────────────────────────────────

export function useAgentRuns(params?: { project_id?: string; status?: string; since?: string }) {
  return useQuery({
    queryKey: ['agent-runs', params],
    queryFn: () => api.getAgentRuns(params),
    refetchInterval: 10000,
  });
}

export function useAgentRun(id: string) {
  return useQuery({
    queryKey: ['agent-run', id],
    queryFn: () => api.getAgentRun(id),
    enabled: !!id,
  });
}

export function useAgentRunStats() {
  return useQuery({
    queryKey: ['agent-run-stats'],
    queryFn: api.getAgentRunStats,
    refetchInterval: 30000,
  });
}

// AI Spend
export function useAiSpend() {
  return useQuery({
    queryKey: ['ai-spend'],
    queryFn: api.getAiSpend,
  });
}

export function useProjectSpend(projectId: string) {
  return useQuery({
    queryKey: ['ai-spend', 'project', projectId],
    queryFn: () => api.getProjectSpend(projectId),
    enabled: !!projectId,
  });
}

export function useBudgetCheck(projectId: string) {
  return useQuery({
    queryKey: ['budget-check', projectId],
    queryFn: () => api.getBudgetCheck(projectId),
    enabled: !!projectId,
  });
}

export function useModelPricing() {
  return useQuery({
    queryKey: ['model-pricing'],
    queryFn: api.getModelPricing,
  });
}

export function useUpdateModelPricing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (pricing: Record<string, { input: number; output: number }>) =>
      api.updateModelPricing(pricing),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['model-pricing'] });
    },
  });
}

// ─── Task Analysis (Phase 1) ─────────────────────────────

export function useAnalyseTasks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.analyseTasks(projectId),
    onSuccess: (_, projectId) => {
      qc.invalidateQueries({ queryKey: ['tasks', projectId] });
      qc.invalidateQueries({ queryKey: ['tasks-with-children', projectId] });
    },
  });
}

export function useSummarizeTask() {
  return useMutation({
    mutationFn: (taskId: string) => api.summarizeTask(taskId),
  });
}

export function useSummarizeAllTasks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.summarizeAllTasks(projectId),
    onSuccess: (_, projectId) => {
      qc.invalidateQueries({ queryKey: ['tasks', projectId] });
      qc.invalidateQueries({ queryKey: ['tasks-with-children', projectId] });
      qc.invalidateQueries({ queryKey: ['focus-board'] });
    },
  });
}

// ─── Prompt Split (Phase 2) ─────────────────────────────

export function useAnalyseSplit() {
  return useMutation({
    mutationFn: (promptId: string) => api.analyseSplit(promptId),
  });
}

export function useSplitPrompt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ promptId, phases }: { promptId: string; phases: Array<{ phase_number: number; label: string; instructions: string }> }) =>
      api.splitPrompt(promptId, phases),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
      qc.invalidateQueries({ queryKey: ['dependency-graph'] });
    },
  });
}

// ─── Dependencies (Phase 3) ─────────────────────────────

export function useDependencyGraph(projectId: string) {
  return useQuery({
    queryKey: ['dependency-graph', projectId],
    queryFn: () => api.getDependencyGraph(projectId),
    enabled: !!projectId,
  });
}

export function useSetDependencies() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ promptId, depends_on }: { promptId: string; depends_on: string[] }) =>
      api.setDependencies(promptId, depends_on),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
      qc.invalidateQueries({ queryKey: ['dependency-graph'] });
    },
  });
}

export function useForceExecute() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ promptId, reason }: { promptId: string; reason?: string }) =>
      api.forceExecute(promptId, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
      qc.invalidateQueries({ queryKey: ['dependency-graph'] });
    },
  });
}

// ─── Status Snapshots (Phase 4) ─────────────────────────

export function useStatusSnapshot(projectId: string) {
  return useQuery({
    queryKey: ['status-snapshot', projectId],
    queryFn: () => api.getStatusSnapshot(projectId),
    enabled: !!projectId,
  });
}

export function useCompleteWithSnapshot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (promptId: string) => api.completeWithSnapshot(promptId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
      qc.invalidateQueries({ queryKey: ['dependency-graph'] });
      qc.invalidateQueries({ queryKey: ['status-snapshot'] });
    },
  });
}

// Agent Context
export function useAgentContext(projectId: string) {
  return useQuery({
    queryKey: ['agent-context', projectId],
    queryFn: () => api.getAgentContext(projectId),
    enabled: !!projectId,
  });
}

export function useUpdateAgentContext() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, ...data }: { projectId: string; run_id?: string; prompt_id?: string; run_summary?: string; run_output?: string }) =>
      api.updateAgentContext(projectId, data),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ['agent-context', vars.projectId] });
    },
  });
}

export function useResetAgentContext() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.resetAgentContext(projectId),
    onSuccess: (_, projectId) => {
      qc.invalidateQueries({ queryKey: ['agent-context', projectId] });
    },
  });
}

// Documentation Freshness
export function useDocFreshness(projectId: string) {
  return useQuery({
    queryKey: ['doc-freshness', projectId],
    queryFn: () => api.getDocFreshness(projectId),
    enabled: !!projectId,
  });
}

export function useMarkDocRefreshed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.markDocRefreshed(projectId),
    onSuccess: (_, projectId) => {
      qc.invalidateQueries({ queryKey: ['doc-freshness', projectId] });
    },
  });
}

export function useRequestDocRefresh() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.requestDocRefresh(projectId),
    onSuccess: (_, projectId) => {
      qc.invalidateQueries({ queryKey: ['doc-freshness', projectId] });
      qc.invalidateQueries({ queryKey: ['project'] });
    },
  });
}

// ─── Prompt Enhancement ─────────────────────────────────────

export function useAddGuardrails() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (promptId: string) => api.addGuardrails(promptId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
    },
  });
}

export function useResolveQuestions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (promptId: string) => api.resolveQuestions(promptId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
    },
  });
}

// ─── Fleet: Machines ────────────────────────────────────────

export function useMachines() {
  return useQuery({
    queryKey: ['machines'],
    queryFn: api.getMachines,
    refetchInterval: 15000,
  });
}

export function useMachine(id: string) {
  return useQuery({
    queryKey: ['machine', id],
    queryFn: () => api.getMachine(id),
    enabled: !!id,
  });
}

export function useCreateMachine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { hostname: string; display_name?: string; ip_address?: string; terminal_url: string; tags?: string[] }) =>
      api.createMachine(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['machines'] });
    },
  });
}

export function useUpdateMachine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateMachine(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['machines'] });
    },
  });
}

export function useDeleteMachine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteMachine,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['machines'] });
    },
  });
}

// ─── Fleet: Execution Queue ─────────────────────────────────

export function useExecutionQueue(params?: { project_id?: string; machine_id?: string; status?: string }) {
  return useQuery({
    queryKey: ['execution-queue', params],
    queryFn: () => api.getExecutionQueue(params),
    refetchInterval: 5000,
  });
}

export function useQueueExecution() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { project_id: string; prompt_id: string; target_machine_id: string; batch_id?: string }) =>
      api.queueExecution(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['execution-queue'] });
      qc.invalidateQueries({ queryKey: ['execution-locks'] });
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
    },
  });
}

export function useUpdateQueueEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateQueueEntry(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['execution-queue'] });
      qc.invalidateQueries({ queryKey: ['execution-locks'] });
    },
  });
}

// ─── Fleet: Execution Locks ─────────────────────────────────

export function useExecutionLocks(projectId?: string) {
  return useQuery({
    queryKey: ['execution-locks', projectId],
    queryFn: () => api.getExecutionLocks(projectId),
    refetchInterval: 10000,
  });
}

export function useReleaseLock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.releaseLock,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['execution-locks'] });
      qc.invalidateQueries({ queryKey: ['execution-queue'] });
    },
  });
}

// ─── Fleet: Sync State ──────────────────────────────────────

export function useSyncState(params?: { project_id?: string; machine_id?: string }) {
  return useQuery({
    queryKey: ['sync-state', params],
    queryFn: () => api.getSyncState(params),
    refetchInterval: 10000,
  });
}

export function useUpdateSyncState() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.updateSyncState,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sync-state'] });
    },
  });
}

// ─── Fleet: Execution Log ───────────────────────────────────

export function useExecutionLog(params?: { project_id?: string; machine_id?: string; limit?: number }) {
  return useQuery({
    queryKey: ['execution-log', params],
    queryFn: () => api.getExecutionLog(params),
  });
}

// ─── Fleet: Path Overrides ──────────────────────────────────

export function usePathOverrides(projectId: string) {
  return useQuery({
    queryKey: ['path-overrides', projectId],
    queryFn: () => api.getPathOverrides(projectId),
    enabled: !!projectId,
  });
}

export function useSetPathOverride() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, machineId, path }: { projectId: string; machineId: string; path: string }) =>
      api.setPathOverride(projectId, machineId, path),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['path-overrides'] });
    },
  });
}

// ─── Workspace Management ───────────────────────────────────

export function useWorkspaceConfigs(projectId?: string) {
  return useQuery({
    queryKey: ['workspace-configs', projectId],
    queryFn: () => api.getWorkspaceConfigs(projectId),
    enabled: projectId !== undefined,
  });
}

export function useCreateWorkspaceConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createWorkspaceConfig,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workspace-configs'] });
    },
  });
}

export function useUpdateWorkspaceConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateWorkspaceConfig(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workspace-configs'] });
    },
  });
}

export function useDeleteWorkspaceConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteWorkspaceConfig,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workspace-configs'] });
    },
  });
}

export function useActivateWorkspace() {
  return useMutation({
    mutationFn: ({ projectId, configId }: { projectId: string; configId?: string }) =>
      api.activateWorkspace(projectId, configId),
  });
}

// ─── Browser Sessions & Snapshots ───────────────────────────

export function useBrowserSessions(limit = 20) {
  return useQuery({
    queryKey: ['browser-sessions', limit],
    queryFn: () => api.getBrowserSessions(limit),
    refetchInterval: 30000,
  });
}

export function useLatestBrowserSession() {
  return useQuery({
    queryKey: ['browser-session-latest'],
    queryFn: api.getLatestBrowserSession,
    refetchInterval: 30000,
  });
}

export function useBrowserSnapshots(projectId?: string) {
  return useQuery({
    queryKey: ['browser-snapshots', projectId],
    queryFn: () => api.getBrowserSnapshots(projectId),
  });
}

export function useDeleteBrowserSnapshot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteBrowserSnapshot,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['browser-snapshots'] });
    },
  });
}

export function useBrowserHistoryStats() {
  return useQuery({
    queryKey: ['browser-history-stats'],
    queryFn: api.getBrowserHistoryStats,
  });
}

export function useBrowsers() {
  return useQuery({
    queryKey: ['browsers'],
    queryFn: api.getBrowsers,
  });
}

// ─── AI Memories (parsed AI chats) ─────────────────────────

export function useAiMemories(search = '', provider = '') {
  return useQuery({
    queryKey: ['ai-memories', search, provider],
    queryFn: () => api.getAiMemories(search, provider),
  });
}

export function useDeleteAiMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteAiMemory,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ai-memories'] }),
  });
}

export function useUpdateAiMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: { title?: string; content?: string } }) =>
      api.updateAiMemory(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ai-memories'] }),
  });
}

export function useGrabAiMemories() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.grabAiMemories,
    // The extension scrapes + saves asynchronously (polls jobs every ~30s);
    // refetch shortly after so freshly-saved memories appear.
    onSuccess: () => {
      setTimeout(() => qc.invalidateQueries({ queryKey: ['ai-memories'] }), 5000);
      setTimeout(() => qc.invalidateQueries({ queryKey: ['ai-memories'] }), 15000);
    },
  });
}

export function useCreateAiMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { title?: string; content: string }) => api.createAiMemory(data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ai-memories'] }),
  });
}

// ─── Saved pages (read-later) + pastes (imported from pastebin) ────────────

export function useSavedPages(read?: '0' | '1') {
  return useQuery({ queryKey: ['saved-pages', read || 'all'], queryFn: () => api.getSavedPages(read) });
}

export function useUpdateSavedPage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: { read?: boolean; note?: string; title?: string } }) =>
      api.updateSavedPage(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['saved-pages'] }),
  });
}

export function useDeleteSavedPage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteSavedPage(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['saved-pages'] }),
  });
}

export function usePastes() {
  return useQuery({ queryKey: ['pastes'], queryFn: () => api.getPastes() });
}

export function useUpdatePaste() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, content }: { id: string; content: string }) => api.updatePaste(id, content),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pastes'] }),
  });
}

// ─── Board of Directors ────────────────────────────────────

export function useBoardAgents() {
  return useQuery({
    queryKey: ['board-agents'],
    queryFn: api.getBoardAgents,
  });
}

export function useCreateBoardAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createBoardAgent,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['board-agents'] }); },
  });
}

export function useUpdateBoardAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateBoardAgent(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['board-agents'] }); },
  });
}

export function useDeleteBoardAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteBoardAgent,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['board-agents'] }); },
  });
}

export function useBoardQueries(limit = 20) {
  return useQuery({
    queryKey: ['board-queries', limit],
    queryFn: () => api.getBoardQueries(limit),
    refetchInterval: 10000,
  });
}

export function useBoardQuery(id: string) {
  return useQuery({
    queryKey: ['board-query', id],
    queryFn: () => api.getBoardQuery(id),
    enabled: !!id,
    refetchInterval: 5000,
  });
}

export function useCreateBoardQuery() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createBoardQuery,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['board-queries'] });
    },
  });
}

export function useUpdateBoardResponse() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateBoardResponse(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['board-queries'] });
      qc.invalidateQueries({ queryKey: ['board-query'] });
    },
  });
}

export function useCreateBoardQueryComment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ queryId, content }: { queryId: string; content: string }) =>
      api.createBoardQueryComment(queryId, content),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['board-queries'] });
    },
  });
}

export function useCreateBoardQueryAttachment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ queryId, data }: { queryId: string; data: { file_name: string; mime_type: string; data: string } }) =>
      api.createBoardQueryAttachment(queryId, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['board-queries'] });
    },
  });
}

export function useDeleteBoardQueryAttachment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteBoardQueryAttachment,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['board-queries'] });
    },
  });
}

// ─── Agent Memory & Benchmarks ─────────────────────────────

export function useAgentMemory(agentId: string, type?: string) {
  return useQuery({
    queryKey: ['agent-memory', agentId, type],
    queryFn: () => api.getAgentMemory(agentId, type),
    enabled: !!agentId,
  });
}

export function useCreateAgentMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, ...data }: { agentId: string; memory_type?: string; content: string; metadata?: any }) =>
      api.createAgentMemory(agentId, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['agent-memory'] }); },
  });
}

export function useClearAgentMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, type }: { agentId: string; type?: string }) =>
      api.clearAgentMemory(agentId, type),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['agent-memory'] }); },
  });
}

export function useAgentBenchmarks(agentId: string) {
  return useQuery({
    queryKey: ['agent-benchmarks', agentId],
    queryFn: () => api.getAgentBenchmarks(agentId),
    enabled: !!agentId,
  });
}

export function useCreateAgentBenchmark() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, ...data }: { agentId: string; task_description: string; score?: number; duration_seconds?: number; notes?: string }) =>
      api.createAgentBenchmark(agentId, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['agent-benchmarks'] }); },
  });
}

export function useDeleteAgentBenchmark() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteAgentBenchmark,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['agent-benchmarks'] }); },
  });
}

// ─── Agent Questions ───────────────────────────────────────

export function useAgentQuestions(params?: { agent_id?: string; status?: string }) {
  return useQuery({
    queryKey: ['agent-questions', params],
    queryFn: () => api.getAgentQuestions(params),
    refetchInterval: 15000,
  });
}

export function useAnswerAgentQuestion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, answer_text }: { id: string; answer_text: string }) =>
      api.answerAgentQuestion(id, answer_text),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['agent-questions'] }); },
  });
}

export function useKillAgentSession() {
  return useMutation({
    mutationFn: api.killAgentSession,
  });
}

export function useSuggestAgent() {
  return useMutation({
    mutationFn: api.suggestAgent,
  });
}

export function useRecommendAgent() {
  return useMutation({
    mutationFn: api.recommendAgent,
  });
}

// ─── Deployment ────────────────────────────────────────────

export function useDeployProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.deployProject(projectId, true),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['execution-queue'] });
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
    },
  });
}

// ─── Web AI jobs (browser-driven LLM via the extension) ──
export function useBrowserJobs(projectId?: string) {
  return useQuery({
    queryKey: ['browser-jobs', projectId],
    queryFn: () => api.getBrowserJobs(projectId!),
    enabled: !!projectId,
    // Poll fast while a job is in flight, slow otherwise.
    refetchInterval: (query: any) => {
      const data = query.state.data as any[] | undefined;
      return data && data.some((j) => j.status === 'queued' || j.status === 'running') ? 3000 : 20000;
    },
  });
}

export function useCreateBrowserJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { project_id?: string; provider: string; prompt: string; mode?: string; write_to_disk?: boolean }) =>
      api.createBrowserJob(data),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['browser-jobs', vars.project_id] });
      qc.invalidateQueries({ queryKey: ['notes'] });
    },
  });
}

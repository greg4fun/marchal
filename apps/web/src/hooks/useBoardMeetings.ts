import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

export interface MeetingActionable {
  id: string;
  meeting_id: string;
  seq: number;
  title: string;
  body_md: string;
  rationale?: string | null;
  suggested_target: 'chairman' | 'project';
  project_id?: string | null;
  status: 'proposed' | 'approved' | 'dismissed' | 'executed';
  final_text?: string | null;
  final_target?: string | null;
  final_project_id?: string | null;
  executed_ref?: string | null;
  approved_at?: string | null;
  created_at: string;
  // Present on rows from GET /board/actionables (cross-meeting hub view).
  meeting_title?: string;
  meeting_created_at?: string;
}

export interface BoardMeeting {
  id: string;
  title: string;
  status: 'preparing' | 'in_session' | 'consolidating' | 'complete' | 'error';
  agenda_md?: string | null;
  report_md?: string | null;
  error?: string | null;
  query_id?: string | null;
  chat_message_id?: string | null;
  created_at: string;
  completed_at?: string | null;
  actionable_count?: number;
  proposed_count?: number;
  done_count?: number;
  actionables?: MeetingActionable[];
}

const RUNNING = ['preparing', 'in_session', 'consolidating'];

export function useBoardMeetings() {
  return useQuery<BoardMeeting[]>({
    queryKey: ['board-meetings'],
    queryFn: () => api.getBoardMeetings(),
    // Poll only while a meeting is running (pipeline phases take minutes).
    refetchInterval: (query) =>
      (query.state.data || []).some(m => RUNNING.includes(m.status)) ? 15_000 : false,
    refetchIntervalInBackground: false,
  });
}

export function useBoardMeeting(id: string | null) {
  return useQuery<BoardMeeting>({
    queryKey: ['board-meeting', id],
    queryFn: () => api.getBoardMeeting(id!),
    enabled: !!id,
    refetchInterval: (query) =>
      query.state.data && RUNNING.includes(query.state.data.status) ? 15_000 : false,
    refetchIntervalInBackground: false,
  });
}

export function useConveneBoardMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.conveneBoardMeeting(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['board-meetings'] }),
  });
}

// Cross-meeting actionables list — the CEO Actionables hub view.
export function useBoardActionables(status: string = 'proposed') {
  return useQuery<MeetingActionable[]>({
    queryKey: ['board-actionables', status],
    queryFn: () => api.getBoardActionables(status),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}

export function useApproveActionable() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: { final_text: string; target: 'chairman' | 'project'; project_id?: string | null } }) =>
      api.approveMeetingActionable(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['board-meetings'] });
      qc.invalidateQueries({ queryKey: ['board-meeting'] });
      qc.invalidateQueries({ queryKey: ['board-actionables'] });
      qc.invalidateQueries({ queryKey: ['chairman-messages'] });
    },
  });
}

// Approve without executing — creates a project task from the actionable.
export function useApproveActionableAsTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: { final_text: string; project_id: string } }) =>
      api.approveMeetingActionableAsTask(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['board-meetings'] });
      qc.invalidateQueries({ queryKey: ['board-meeting'] });
      qc.invalidateQueries({ queryKey: ['board-actionables'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
}

export function useDismissActionable() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.dismissMeetingActionable(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['board-meetings'] });
      qc.invalidateQueries({ queryKey: ['board-meeting'] });
      qc.invalidateQueries({ queryKey: ['board-actionables'] });
    },
  });
}

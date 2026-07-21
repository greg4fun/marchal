import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

export interface SchedulerJob {
  id: string;
  name: string;
  description?: string | null;
  job_type: 'prompt' | 'ai_news' | 'chairman_checkin' | 'board_query' | 'board_meeting';
  schedule_kind: 'interval' | 'daily' | 'weekly';
  interval_minutes?: number | null;
  run_at_time?: string | null;   // 'HH:MM'
  run_on_days?: string | null;   // JSON array of 0-6
  active_from?: string | null;
  active_to?: string | null;
  timezone: string;
  payload: string;               // JSON
  target_machine_id?: string | null;
  machine_name?: string | null;
  machine_status?: string | null;
  enabled: number;
  last_run_at?: string | null;
  next_run_at?: string | null;   // UTC 'YYYY-MM-DD HH:MM:SS'
  last_status?: string | null;
  last_error?: string | null;
  latest_run_status?: string | null;
  latest_run_at?: string | null;
}

export function useSchedulerJobs() {
  return useQuery<SchedulerJob[]>({
    queryKey: ['scheduler-jobs'],
    queryFn: api.getSchedulerJobs,
    refetchInterval: 30000,
  });
}

export function useCreateSchedulerJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: any) => api.createSchedulerJob(data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['scheduler-jobs'] }),
  });
}

export function useUpdateSchedulerJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateSchedulerJob(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['scheduler-jobs'] }),
  });
}

export function useDeleteSchedulerJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteSchedulerJob(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['scheduler-jobs'] }),
  });
}

export function useRunSchedulerJobNow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.runSchedulerJobNow(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['scheduler-jobs'] }),
  });
}

export function useSchedulerJobRuns(jobId: string | null) {
  return useQuery<any[]>({
    queryKey: ['scheduler-job-runs', jobId],
    queryFn: () => api.getSchedulerJobRuns(jobId!),
    enabled: !!jobId,
    refetchInterval: 15000,
  });
}

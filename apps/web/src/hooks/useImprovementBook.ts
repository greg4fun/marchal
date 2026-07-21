import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

export type BookSeverity = 'info' | 'low' | 'medium' | 'high' | 'critical';
export type BookEntryStatus = 'open' | 'acknowledged' | 'actioned' | 'dismissed' | 'resolved';

export interface BookEvidence {
  source: string;
  record_id: string;
  excerpt?: string;
}

export interface BookEntry {
  id: string;
  chapter_id: string;
  run_id?: string | null;
  fingerprint: string;
  title: string;
  body_md: string;
  recommendation_md?: string | null;
  severity: BookSeverity;
  status: BookEntryStatus;
  evidence?: string | null;
  occurrences: number;
  task_id?: string | null;
  project_id?: string | null;
  first_seen_at: string;
  last_seen_at: string;
}

export interface BookChapter {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  seq: number;
  entries: BookEntry[];
}

export interface DoctorRun {
  id: string;
  status: 'queued' | 'scanning' | 'analyzing' | 'complete' | 'error';
  trigger: 'scheduled' | 'manual';
  agents_checked: number;
  agents_unhealthy: number;
  records_scanned: number;
  sources_scanned?: string | null;
  findings_count: number;
  entries_created: number;
  entries_updated: number;
  summary_md?: string | null;
  error?: string | null;
  started_at: string;
  finished_at?: string | null;
}

export interface ImprovementBook {
  chapters: BookChapter[];
  total_entries: number;
  last_run: DoctorRun | null;
}

const RUNNING = ['queued', 'scanning', 'analyzing'];

export function useImprovementBook(status = 'open') {
  return useQuery<ImprovementBook>({
    queryKey: ['improvement-book', status],
    queryFn: () => api.getImprovementBook(status),
    // Poll only while the doctor is mid-run — the analysis pass takes minutes.
    refetchInterval: (query) =>
      query.state.data?.last_run && RUNNING.includes(query.state.data.last_run.status) ? 15_000 : false,
    refetchIntervalInBackground: false,
  });
}

export function useDoctorRuns(limit = 10) {
  return useQuery<DoctorRun[]>({
    queryKey: ['doctor-runs', limit],
    queryFn: () => api.getDoctorRuns(limit),
    refetchInterval: (query) =>
      (query.state.data || []).some(r => RUNNING.includes(r.status)) ? 15_000 : false,
    refetchIntervalInBackground: false,
  });
}

export function useDoctorCursors() {
  return useQuery<any[]>({
    queryKey: ['doctor-cursors'],
    queryFn: () => api.getDoctorCursors(),
  });
}

function invalidateBook(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ['improvement-book'] });
  qc.invalidateQueries({ queryKey: ['doctor-runs'] });
  qc.invalidateQueries({ queryKey: ['doctor-cursors'] });
}

export function useRunDoctorCheck() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.runDoctorCheck(),
    onSuccess: () => invalidateBook(qc),
  });
}

export function useUpdateBookEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: { status?: string; severity?: string } }) =>
      api.updateBookEntry(id, data),
    onSuccess: () => invalidateBook(qc),
  });
}

export function usePromoteBookEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, project_id }: { id: string; project_id: string }) =>
      api.promoteBookEntry(id, project_id),
    onSuccess: () => {
      invalidateBook(qc);
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
}

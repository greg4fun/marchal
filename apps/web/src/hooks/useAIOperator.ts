// TanStack hooks for AI Operator mode (prompt versions, evals, routing, costs)
// and Inventor's promote action. Follows the useProjects.ts conventions.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

// ── Prompt versions ──

export function usePromptVersions(promptId: string | null) {
  return useQuery({
    queryKey: ['prompt-versions', promptId],
    queryFn: () => api.getPromptVersions(promptId!),
    enabled: !!promptId,
  });
}

export function usePromptVersion(promptId: string | null, version: number | null) {
  return useQuery({
    queryKey: ['prompt-version', promptId, version],
    queryFn: () => api.getPromptVersion(promptId!, version!),
    enabled: !!promptId && version != null,
  });
}

// ── Evals ──

export function useEvalDatasets() {
  return useQuery({ queryKey: ['eval-datasets'], queryFn: api.getEvalDatasets });
}

export function useEvalDataset(id: string | null) {
  return useQuery({
    queryKey: ['eval-dataset', id],
    queryFn: () => api.getEvalDataset(id!),
    enabled: !!id,
  });
}

export function useCreateEvalDataset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createEvalDataset,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['eval-datasets'] }),
  });
}

export function useDeleteEvalDataset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteEvalDataset,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['eval-datasets'] });
      qc.invalidateQueries({ queryKey: ['eval-health'] });
    },
  });
}

export function useCreateEvalCase(datasetId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { input_md: string; expected_md?: string; grader?: string }) =>
      api.createEvalCase(datasetId, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['eval-dataset', datasetId] }),
  });
}

export function useDeleteEvalCase(datasetId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteEvalCase,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['eval-dataset', datasetId] }),
  });
}

export function useCreateEvalRun(datasetId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data?: { prompt_id?: string; model?: string }) => api.createEvalRun(datasetId, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['eval-dataset', datasetId] });
      qc.invalidateQueries({ queryKey: ['eval-health'] });
    },
  });
}

export function useEvalRun(id: string | null) {
  return useQuery({
    queryKey: ['eval-run', id],
    queryFn: () => api.getEvalRun(id!),
    enabled: !!id,
  });
}

export function useGradeEvalResult(runId: string | null, datasetId?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: { id: string; passed?: boolean | null; score?: number; notes?: string }) =>
      api.gradeEvalResult(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['eval-run', runId] });
      if (datasetId) qc.invalidateQueries({ queryKey: ['eval-dataset', datasetId] });
      qc.invalidateQueries({ queryKey: ['eval-health'] });
    },
  });
}

export function useEvalHealth() {
  return useQuery({ queryKey: ['eval-health'], queryFn: api.getEvalHealth });
}

// ── Model routing ──

export function useModelRoutes() {
  return useQuery({ queryKey: ['model-routes'], queryFn: api.getModelRoutes });
}

export function useSaveModelRoute() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ feature, ...data }: { feature: string; model: string; fallback_model?: string; max_cost_usd_per_call?: number; notes?: string }) =>
      api.saveModelRoute(feature, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['model-routes'] }),
  });
}

// ── Costs ──

export function useAiCostSummary(params?: { group?: 'feature' | 'project' | 'model'; days?: number }) {
  return useQuery({
    queryKey: ['ai-cost-summary', params],
    queryFn: () => api.getAiCostSummary(params),
  });
}

// ── Inventor ──

export function usePromoteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, to_status }: { id: string; to_status: 'exploring' | 'building' }) =>
      api.promoteProject(id, to_status),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['project'] });
    },
  });
}

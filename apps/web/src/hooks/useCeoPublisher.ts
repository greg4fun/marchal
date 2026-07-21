// TanStack hooks for CEO (portfolio, gaps, weekly focus, goals) and Publisher
// (growth tracks, content, partners). useProjects.ts conventions.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

// ── CEO ──

export function useCeoPortfolio() {
  return useQuery({ queryKey: ['ceo-portfolio'], queryFn: api.getCeoPortfolio, refetchInterval: 60_000 });
}

export function useCeoGaps() {
  return useQuery({ queryKey: ['ceo-gaps'], queryFn: api.getCeoGaps, refetchInterval: 60_000 });
}

export function useWeeklyFocus() {
  return useQuery({ queryKey: ['weekly-focus'], queryFn: api.getWeeklyFocus });
}

export function useSetWeeklyFocus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.setWeeklyFocus,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['weekly-focus'] }),
  });
}

export function useGoals() {
  return useQuery({ queryKey: ['goals'], queryFn: api.getGoals });
}

export function useCreateGoal() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.createGoal, onSuccess: () => qc.invalidateQueries({ queryKey: ['goals'] }) });
}

export function useUpdateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateGoal(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['goals'] }),
  });
}

export function useCreateMilestone() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ goalId, ...data }: { goalId: string; title: string; due_date?: string }) =>
      api.createMilestone(goalId, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['goals'] }),
  });
}

export function useUpdateMilestone() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateMilestone(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['goals'] }),
  });
}

export function useUpdateIngestTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'pending' | 'ingested' | 'dismissed' }) =>
      api.updateIngestTask(id, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ceo-gaps'] }),
  });
}

// ── Publisher ──

export function useGrowthTracks() {
  return useQuery({ queryKey: ['growth-tracks'], queryFn: api.getGrowthTracks });
}

export function useGrowthTrack(projectId: string | null) {
  return useQuery({
    queryKey: ['growth-track', projectId],
    queryFn: () => api.getGrowthTrack(projectId!),
    enabled: !!projectId,
    retry: (count, err: any) => !String(err?.message).includes('no_track') && count < 2,
  });
}

export function useCreateGrowthTrack() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createGrowthTrack,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['growth-tracks'] });
      qc.invalidateQueries({ queryKey: ['growth-track'] });
    },
  });
}

export function useUpdateGrowthTrack() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateGrowthTrack(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['growth-tracks'] });
      qc.invalidateQueries({ queryKey: ['growth-track'] });
    },
  });
}

export function useTrackContent(trackId: string | null, params?: { from?: string; to?: string }) {
  return useQuery({
    queryKey: ['track-content', trackId, params],
    queryFn: () => api.getTrackContent(trackId!, params),
    enabled: !!trackId,
  });
}

export function useCreateContentItem(trackId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { title: string; body_md?: string; channel?: string; status?: string; scheduled_for?: string }) =>
      api.createContentItem(trackId, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['track-content'] });
      qc.invalidateQueries({ queryKey: ['publisher-next-up'] });
      qc.invalidateQueries({ queryKey: ['growth-tracks'] });
    },
  });
}

export function useUpdateContentItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updateContentItem(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['track-content'] });
      qc.invalidateQueries({ queryKey: ['publisher-next-up'] });
      qc.invalidateQueries({ queryKey: ['growth-tracks'] });
    },
  });
}

export function useTrackPartners(trackId: string | null) {
  return useQuery({
    queryKey: ['track-partners', trackId],
    queryFn: () => api.getTrackPartners(trackId!),
    enabled: !!trackId,
  });
}

export function useCreatePartner(trackId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { name: string; contact?: string; stage?: string; notes_md?: string }) =>
      api.createPartner(trackId, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['track-partners'] }),
  });
}

export function useUpdatePartner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: any) => api.updatePartner(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['track-partners'] }),
  });
}

export function usePublisherNextUp() {
  return useQuery({ queryKey: ['publisher-next-up'], queryFn: api.getPublisherNextUp });
}

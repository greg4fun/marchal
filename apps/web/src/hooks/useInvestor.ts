// TanStack hooks for Investor mode (pitch packs). useProjects.ts conventions.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

export function usePitchReadiness() {
  return useQuery({ queryKey: ['pitch-readiness'], queryFn: api.getPitchReadiness });
}

export function useProjectPitchPacks(projectId: string | null) {
  return useQuery({
    queryKey: ['project-pitch-packs', projectId],
    queryFn: () => api.getProjectPitchPacks(projectId!),
    enabled: !!projectId,
  });
}

export function usePitchPack(id: string | null) {
  return useQuery({
    queryKey: ['pitch-pack', id],
    queryFn: () => api.getPitchPack(id!),
    enabled: !!id,
  });
}

export function useCreatePitchPack() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, audience }: { projectId: string; audience?: 'vc' | 'internal' | 'enterprise' }) =>
      api.createPitchPack(projectId, audience),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pitch-readiness'] }),
  });
}

export function useUpdatePitchPack(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: any) => api.updatePitchPack(id, data),
    onSuccess: (updated) => {
      qc.setQueryData(['pitch-pack', id], updated);
      qc.invalidateQueries({ queryKey: ['pitch-readiness'] });
    },
  });
}

export function useBootstrapPitchPacks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.bootstrapPitchPacks,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pitch-readiness'] }),
  });
}

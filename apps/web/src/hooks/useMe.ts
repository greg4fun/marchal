import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

export interface PersonalFact {
  id: string;
  category: string;
  content: string;
  source: string;
  pinned: number;
  created_at: string;
  updated_at: string;
}

export function usePersonalFacts(category?: string) {
  return useQuery({
    queryKey: ['personal-facts', category || 'all'],
    queryFn: () => api.getPersonalFacts(category),
  });
}

export function useCreatePersonalFact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createPersonalFact,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal-facts'] });
      qc.invalidateQueries({ queryKey: ['coach-context'] });
    },
  });
}

export function useCreatePersonalFactsBulk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createPersonalFactsBulk,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal-facts'] });
      qc.invalidateQueries({ queryKey: ['coach-context'] });
    },
  });
}

export function useUpdatePersonalFact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: { category?: string; content?: string; pinned?: boolean } }) =>
      api.updatePersonalFact(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal-facts'] });
      qc.invalidateQueries({ queryKey: ['coach-context'] });
    },
  });
}

export function useDeletePersonalFact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deletePersonalFact,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal-facts'] });
      qc.invalidateQueries({ queryKey: ['coach-context'] });
    },
  });
}

export function useParsePersonalFacts() {
  return useMutation({
    mutationFn: api.parsePersonalFacts,
  });
}

export function useImportPersonalFactsFromProfile() {
  return useMutation({
    mutationFn: api.importPersonalFactsFromProfile,
  });
}

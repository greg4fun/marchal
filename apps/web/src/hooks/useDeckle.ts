// TanStack hooks for Deckle interactive decks (migration 0084). useProjects.ts conventions.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

export function useProjectDeckleDecks(projectId: string | null) {
  return useQuery({
    queryKey: ['deckle-decks', projectId],
    queryFn: () => api.getProjectDeckleDecks(projectId!),
    enabled: !!projectId,
  });
}

export function useDeckleDeckQuestions(deckId: string | null, openOnly = false) {
  return useQuery({
    queryKey: ['deckle-questions', deckId, openOnly],
    queryFn: () => api.getDeckleDeckQuestions(deckId!, openOnly),
    enabled: !!deckId,
  });
}

/** Publish or regenerate the investor deck for a pitch pack. Regeneration reuses the
 *  same URL and access code, so the deck list is invalidated rather than appended to. */
export function usePublishPitchPackDeck(projectId?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ packId, visibility }: { packId: string; visibility?: 'public' | 'private' }) =>
      api.publishPitchPackDeck(packId, visibility),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deckle-decks', projectId] });
      qc.invalidateQueries({ queryKey: ['pitch-readiness'] });
    },
  });
}

/** Pull live audience questions from Deckle into marshal. */
export function useRefreshDeckleQuestions(projectId?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (deckId: string) => api.refreshDeckleDeckQuestions(deckId),
    onSuccess: (_res, deckId) => {
      qc.invalidateQueries({ queryKey: ['deckle-questions', deckId] });
      qc.invalidateQueries({ queryKey: ['deckle-decks', projectId] });
    },
  });
}

export function useBoardMeetingDeck(meetingId: string | null) {
  return useQuery({
    queryKey: ['board-meeting-deck', meetingId],
    queryFn: () => api.getBoardMeetingDeck(meetingId!),
    enabled: !!meetingId,
    // A meeting legitimately has no deck until someone publishes one; a 404 is a
    // normal state, not a transient failure worth retrying.
    retry: false,
  });
}

export function usePublishBoardMeetingDeck() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (meetingId: string) => api.publishBoardMeetingDeck(meetingId),
    onSuccess: (deck, meetingId) => {
      qc.setQueryData(['board-meeting-deck', meetingId], deck);
    },
  });
}

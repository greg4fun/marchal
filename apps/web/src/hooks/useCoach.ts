import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useCallback, useRef, useState } from 'react';

export function useCoachProfile() {
  return useQuery({
    queryKey: ['coach-profile'],
    queryFn: api.getCoachProfile,
  });
}

export function useUpdateCoachProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, value }: { key: string; value: string }) =>
      api.updateCoachProfile(key, value),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['coach-profile'] });
      qc.invalidateQueries({ queryKey: ['coach-context'] });
    },
  });
}

export function useCoachMessages() {
  return useQuery({
    queryKey: ['coach-messages'],
    queryFn: () => api.getCoachMessages(),
  });
}

export function useClearCoachHistory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.clearCoachMessages,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['coach-messages'] });
    },
  });
}

export function useCoachContext() {
  return useQuery({
    queryKey: ['coach-context'],
    queryFn: api.getCoachContext,
  });
}

export function useRefreshAllProjectKnowledge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.refreshAllProjectKnowledge,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['coach-context'] });
      qc.invalidateQueries({ queryKey: ['doc-freshness'] });
      qc.invalidateQueries({ queryKey: ['project'] });
    },
  });
}

export function useLatestCheckin() {
  return useQuery({
    queryKey: ['latest-checkin'],
    queryFn: api.getLatestCheckin,
  });
}

export function useSubmitCheckin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.submitCheckin,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['latest-checkin'] });
      qc.invalidateQueries({ queryKey: ['coach-context'] });
    },
  });
}

export interface CoachAction {
  type: string;
  detail: string;
}

export function useSendCoachMessage() {
  const qc = useQueryClient();
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [actions, setActions] = useState<CoachAction[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const send = useCallback(async (message: string) => {
    setIsStreaming(true);
    setStreamingContent('');
    setActions([]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch('/api/coach/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: res.statusText }));
        throw new Error(err.error || res.statusText);
      }

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let full = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const data = line.slice(6).trim();
          if (data === '[DONE]') continue;

          try {
            const parsed = JSON.parse(data);
            if (parsed.delta) {
              full += parsed.delta;
              setStreamingContent(full);
            }
            if (parsed.action) {
              setActions(prev => [...prev, parsed.action]);
            }
            if (parsed.error) {
              throw new Error(parsed.error);
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue;
            throw e;
          }
        }
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        throw err;
      }
    } finally {
      setIsStreaming(false);
      setStreamingContent('');
      setActions([]);
      abortRef.current = null;
      // Invalidate all caches that coach tools might have modified
      qc.invalidateQueries({ queryKey: ['coach-messages'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['notes'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['coach-context'] });
    }
  }, [qc]);

  const abort = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  return { send, abort, isStreaming, streamingContent, actions };
}

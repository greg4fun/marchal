import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

export interface ChairmanMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  status: 'pending' | 'processing' | 'complete' | 'error';
  error?: string | null;
  source: 'user' | 'checkin' | 'ai_news' | 'system' | 'board_meeting' | 'meeting_actionable';
  in_reply_to_id?: string | null;
  created_at: string;
}

// A turn is in flight when the newest user/system row hasn't been answered yet.
export function isTurnPending(messages: ChairmanMessage[] | undefined): boolean {
  if (!messages || messages.length === 0) return false;
  const last = messages[messages.length - 1];
  return last.role !== 'assistant' && (last.status === 'pending' || last.status === 'processing');
}

export function useChairmanMessages() {
  return useQuery<ChairmanMessage[]>({
    queryKey: ['chairman-messages'],
    queryFn: () => api.getChairmanMessages(200),
    // Poll only while a turn is in flight: 3s for the first 5 minutes, then
    // back off to 15s. Idle chat makes zero requests.
    refetchInterval: (query) => {
      const msgs = query.state.data;
      if (!isTurnPending(msgs)) return false;
      const last = msgs![msgs!.length - 1];
      const ageMs = Date.now() - new Date(last.created_at.replace(' ', 'T') + 'Z').getTime();
      return ageMs > 5 * 60_000 ? 15_000 : 3_000;
    },
    refetchIntervalInBackground: false,
  });
}

export function useSendChairmanMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (content: string) => api.sendChairmanMessage(content),
    // Optimistic user bubble so polling + the pending indicator start instantly.
    onMutate: async (content: string) => {
      await queryClient.cancelQueries({ queryKey: ['chairman-messages'] });
      queryClient.setQueryData<ChairmanMessage[]>(['chairman-messages'], (old = []) => [
        ...old,
        {
          id: `tmp-${Date.now()}`,
          role: 'user',
          content,
          status: 'pending',
          source: 'user',
          created_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
        },
      ]);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['chairman-messages'] }),
  });
}

export function useClearChairmanChat() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.clearChairmanMessages(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['chairman-messages'] }),
  });
}

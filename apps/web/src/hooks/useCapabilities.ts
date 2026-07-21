import { useQuery } from '@tanstack/react-query';

export interface SystemCapabilities {
  tmux: boolean;
  claude: boolean;
  codex: boolean;
  gemini: boolean;
  agy: boolean;
  ollama: boolean;
  docker: boolean;
  inContainer: boolean;
}

// What can this marshal host actually run? Self-host only endpoint — on the
// cloud runtime (or older servers) it 404s and we return null, which callers
// treat as "unknown, don't gate anything".
export function useCapabilities() {
  return useQuery<SystemCapabilities | null>({
    queryKey: ['system-capabilities'],
    queryFn: async () => {
      try {
        const res = await fetch('/api/system/capabilities');
        if (!res.ok) return null;
        return (await res.json()) as SystemCapabilities;
      } catch {
        return null;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

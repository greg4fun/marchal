// "Promote idea → project" — the Inventor's primary convergence action.
// A validated status transition (idea → exploring → building), not a new model.

import { useState } from 'react';
import { usePromoteProject } from '../../hooks/useAIOperator';

export function PromoteIdeaButton({ project, compact }: { project: any; compact?: boolean }) {
  const promote = usePromoteProject();
  const [error, setError] = useState<string | null>(null);

  const next = project.status === 'idea' ? 'exploring' : project.status === 'exploring' ? 'building' : null;
  if (!next) return null;

  const label = next === 'exploring' ? 'Promote → Exploring' : 'Promote → Building';

  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <button
        disabled={promote.isPending}
        onClick={() =>
          promote.mutate(
            { id: project.id, to_status: next },
            { onError: (e: any) => setError(e?.message || 'Promotion failed') },
          )
        }
        className={`font-medium rounded-lg border transition-all active:scale-95 disabled:opacity-50 ${
          compact ? 'text-[10px] px-2 py-1' : 'text-[12px] px-3 py-1.5'
        }`}
        style={{
          background: 'var(--mode-accent-soft)',
          borderColor: 'var(--mode-accent-border)',
          color: 'var(--mode-accent-text)',
        }}
      >
        {promote.isPending ? 'Promoting…' : label}
      </button>
      {error && <span className="text-[10px] text-red-400">{error}</span>}
    </span>
  );
}

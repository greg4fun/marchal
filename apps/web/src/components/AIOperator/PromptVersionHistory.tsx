// Version history + line diff for a command prompt (AI Operator's prompt
// library). Select any two versions to see what changed.

import { useMemo, useState } from 'react';
import { usePromptVersions, usePromptVersion } from '../../hooks/useAIOperator';
import { diffLines } from '../../lib/textDiff';

export function PromptVersionHistory({ promptId }: { promptId: string }) {
  const { data: versions = [], isLoading } = usePromptVersions(promptId);
  const [left, setLeft] = useState<number | null>(null);
  const [right, setRight] = useState<number | null>(null);

  // Default: newest vs previous.
  const effLeft = left ?? (versions[1]?.version ?? null);
  const effRight = right ?? (versions[0]?.version ?? null);

  const { data: leftV } = usePromptVersion(promptId, effLeft);
  const { data: rightV } = usePromptVersion(promptId, effRight);

  const diff = useMemo(
    () => (leftV && rightV ? diffLines(leftV.prompt_md || '', rightV.prompt_md || '') : []),
    [leftV, rightV],
  );

  if (isLoading) return <p className="text-xs text-gray-500 animate-pulse">Loading versions…</p>;
  if (versions.length === 0) return <p className="text-[12px] text-gray-600">No versions recorded yet.</p>;

  return (
    <div className="space-y-3">
      <ul className="space-y-1">
        {(versions as any[]).map((v) => (
          <li key={v.id} className="flex items-center gap-2 text-[12px]">
            <span className="font-mono text-gray-400 w-8">v{v.version}</span>
            <span className="text-gray-300 flex-1 truncate">{v.change_note || v.title}</span>
            <span className="text-gray-600">{(v.created_at || '').slice(0, 16).replace('T', ' ')}</span>
            <button
              onClick={() => setLeft(v.version)}
              className={`px-1.5 py-0.5 rounded border text-[10px] ${effLeft === v.version ? 'border-red-500/50 text-red-300' : 'border-gray-700 text-gray-500 hover:text-gray-300'}`}
            >A</button>
            <button
              onClick={() => setRight(v.version)}
              className={`px-1.5 py-0.5 rounded border text-[10px] ${effRight === v.version ? 'border-green-500/50 text-green-300' : 'border-gray-700 text-gray-500 hover:text-gray-300'}`}
            >B</button>
          </li>
        ))}
      </ul>

      {effLeft != null && effRight != null && effLeft !== effRight && (
        <div className="rounded-lg border border-gray-800 bg-gray-950/70 overflow-auto max-h-[45vh]">
          <div className="px-3 py-1.5 text-[10px] text-gray-500 border-b border-gray-800 sticky top-0 bg-gray-950">
            v{effLeft} → v{effRight}
          </div>
          <pre className="text-[11px] leading-relaxed p-3">
            {diff.map((l, i) => (
              <div
                key={i}
                className={
                  l.type === 'added' ? 'bg-green-500/10 text-green-300'
                  : l.type === 'removed' ? 'bg-red-500/10 text-red-400 line-through decoration-red-800'
                  : 'text-gray-500'
                }
              >
                {l.type === 'added' ? '+ ' : l.type === 'removed' ? '- ' : '  '}{l.text || ' '}
              </div>
            ))}
          </pre>
        </div>
      )}
    </div>
  );
}

// One golden dataset: cases CRUD, run shells, manual grading. No fabricated
// numbers — a run completes only when every result is hand-graded (v1 has no
// automated runner; the schema is runner-ready).

import { useState } from 'react';
import {
  useEvalDataset, useCreateEvalCase, useDeleteEvalCase, useCreateEvalRun,
  useEvalRun, useGradeEvalResult,
} from '../../hooks/useAIOperator';

export function EvalDatasetDetail({ datasetId, onBack }: { datasetId: string; onBack: () => void }) {
  const { data: dataset, isLoading } = useEvalDataset(datasetId);
  const createCase = useCreateEvalCase(datasetId);
  const deleteCase = useDeleteEvalCase(datasetId);
  const createRun = useCreateEvalRun(datasetId);
  const [openRunId, setOpenRunId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [expected, setExpected] = useState('');

  if (isLoading || !dataset) return <p className="text-xs text-gray-500 animate-pulse">Loading dataset…</p>;

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="text-[11px] text-gray-500 hover:text-white transition-colors">← All datasets</button>

      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[15px] font-semibold text-white">{dataset.name}</h2>
          {dataset.description && <p className="text-[12px] text-gray-500">{dataset.description}</p>}
        </div>
        <button
          onClick={() => createRun.mutate(undefined)}
          disabled={createRun.isPending || (dataset.cases || []).length === 0}
          className="text-[12px] font-medium rounded-lg px-3 py-1.5 border transition-all active:scale-95 disabled:opacity-40"
          style={{ background: 'var(--mode-accent-soft)', borderColor: 'var(--mode-accent-border)', color: 'var(--mode-accent-text)' }}
        >
          {createRun.isPending ? 'Creating…' : 'New run (grade manually)'}
        </button>
      </div>

      {/* Cases */}
      <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4">
        <h3 className="text-[13px] font-semibold text-gray-200 mb-2">Cases <span className="text-gray-600 font-normal">{(dataset.cases || []).length}</span></h3>
        <ul className="space-y-1.5 mb-3">
          {(dataset.cases || []).map((cse: any) => (
            <li key={cse.id} className="flex items-start gap-2 text-[12px]">
              <span className="text-gray-300 flex-1 min-w-0 truncate">{cse.input_md}</span>
              {cse.expected_md && <span className="text-gray-600 flex-1 min-w-0 truncate">→ {cse.expected_md}</span>}
              <button onClick={() => deleteCase.mutate(cse.id)} className="text-gray-600 hover:text-red-400 flex-shrink-0">✕</button>
            </li>
          ))}
          {(dataset.cases || []).length === 0 && (
            <li className="text-[12px] text-gray-600">No cases yet — add the first below. Tag real production traces as they come in.</li>
          )}
        </ul>
        <form
          className="grid sm:grid-cols-[1fr_1fr_auto] gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!input.trim()) return;
            createCase.mutate({ input_md: input.trim(), expected_md: expected.trim() || undefined });
            setInput(''); setExpected('');
          }}
        >
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Case input…"
            className="bg-gray-950/60 border border-gray-700/70 rounded-lg px-2.5 py-1.5 text-[12px] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-500" />
          <input value={expected} onChange={(e) => setExpected(e.target.value)} placeholder="Expected (optional)…"
            className="bg-gray-950/60 border border-gray-700/70 rounded-lg px-2.5 py-1.5 text-[12px] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-500" />
          <button type="submit" disabled={!input.trim() || createCase.isPending}
            className="text-[12px] rounded-lg px-3 py-1.5 border border-gray-700 text-gray-300 hover:text-white hover:border-gray-500 transition-colors disabled:opacity-40">
            Add case
          </button>
        </form>
      </div>

      {/* Runs */}
      <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4">
        <h3 className="text-[13px] font-semibold text-gray-200 mb-2">Runs</h3>
        {(dataset.runs || []).length === 0 ? (
          <p className="text-[12px] text-gray-600">No runs yet.</p>
        ) : (
          <ul className="space-y-1.5">
            {(dataset.runs || []).map((r: any) => (
              <li key={r.id}>
                <button
                  onClick={() => setOpenRunId(openRunId === r.id ? null : r.id)}
                  className="w-full flex items-center gap-3 text-left text-[12px] rounded-lg px-2 py-1.5 hover:bg-gray-800/40 transition-colors"
                >
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                    r.status === 'completed' ? 'bg-green-500/15 text-green-400' : 'bg-amber-500/15 text-amber-400'
                  }`}>{r.status}</span>
                  <span className="text-gray-400 flex-1">
                    {r.pass_rate != null ? `${Math.round(r.pass_rate * 100)}% pass (${r.pass_count}/${r.pass_count + r.fail_count})` : 'ungraded'}
                  </span>
                  <span className="text-gray-600">{(r.created_at || '').slice(0, 16).replace('T', ' ')}</span>
                </button>
                {openRunId === r.id && <RunGrader runId={r.id} datasetId={datasetId} />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function RunGrader({ runId, datasetId }: { runId: string; datasetId: string }) {
  const { data: run } = useEvalRun(runId);
  const grade = useGradeEvalResult(runId, datasetId);

  if (!run) return <p className="text-xs text-gray-500 animate-pulse px-2 py-2">Loading…</p>;

  return (
    <ul className="mt-1 mb-2 ml-2 space-y-1 border-l border-gray-800 pl-3">
      {(run.results || []).map((res: any) => (
        <li key={res.id} className="flex items-center gap-2 text-[12px]">
          <span className="text-gray-400 flex-1 min-w-0 truncate">{res.input_md}</span>
          <button
            onClick={() => grade.mutate({ id: res.id, passed: true })}
            className={`px-2 py-0.5 rounded border text-[10px] transition-colors ${
              res.passed === 1 ? 'bg-green-500/20 text-green-300 border-green-500/50' : 'border-gray-700 text-gray-500 hover:text-green-300'
            }`}
          >pass</button>
          <button
            onClick={() => grade.mutate({ id: res.id, passed: false })}
            className={`px-2 py-0.5 rounded border text-[10px] transition-colors ${
              res.passed === 0 ? 'bg-red-500/20 text-red-300 border-red-500/50' : 'border-gray-700 text-gray-500 hover:text-red-300'
            }`}
          >fail</button>
        </li>
      ))}
    </ul>
  );
}

import { useAiSpend } from '../../hooks/useProjects';
import { Link } from 'react-router-dom';

export function SpendDashboard() {
  const { data, isLoading } = useAiSpend();

  if (isLoading) return <div className="text-gray-500 text-sm">Loading spend data...</div>;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-white">AI Spend — {data.month}</h2>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-gray-900 rounded-xl border border-gray-800 px-4 py-3">
          <div className="text-xs text-gray-500 uppercase tracking-wider">Total Cost</div>
          <div className="text-2xl font-bold text-white">${data.total_cost.toFixed(4)}</div>
        </div>
        <div className="bg-gray-900 rounded-xl border border-gray-800 px-4 py-3">
          <div className="text-xs text-gray-500 uppercase tracking-wider">Input Tokens</div>
          <div className="text-2xl font-bold text-blue-400">{(data.total_input_tokens / 1000).toFixed(1)}k</div>
        </div>
        <div className="bg-gray-900 rounded-xl border border-gray-800 px-4 py-3">
          <div className="text-xs text-gray-500 uppercase tracking-wider">Output Tokens</div>
          <div className="text-2xl font-bold text-purple-400">{(data.total_output_tokens / 1000).toFixed(1)}k</div>
        </div>
        <div className="bg-gray-900 rounded-xl border border-gray-800 px-4 py-3">
          <div className="text-xs text-gray-500 uppercase tracking-wider">API Calls</div>
          <div className="text-2xl font-bold text-gray-300">
            {data.by_feature.reduce((sum: number, f: any) => sum + f.calls, 0)}
          </div>
        </div>
      </div>

      {/* By Feature */}
      <div className="bg-gray-900 rounded-xl border border-gray-800 p-4">
        <h3 className="text-sm font-semibold text-white mb-3">By Feature</h3>
        <div className="space-y-2">
          {data.by_feature.map((f: any) => {
            const pct = data.total_cost > 0 ? (f.cost / data.total_cost) * 100 : 0;
            return (
              <div key={f.feature} className="flex items-center gap-3">
                <span className="text-xs text-gray-400 w-36 truncate">{f.feature}</span>
                <div className="flex-1 bg-gray-800 rounded-full h-2">
                  <div className="bg-indigo-500 rounded-full h-2" style={{ width: `${Math.max(pct, 1)}%` }} />
                </div>
                <span className="text-xs text-gray-300 w-20 text-right">${f.cost.toFixed(4)}</span>
                <span className="text-xs text-gray-500 w-12 text-right">{f.calls}x</span>
              </div>
            );
          })}
          {data.by_feature.length === 0 && (
            <p className="text-xs text-gray-600">No AI usage recorded this month.</p>
          )}
        </div>
      </div>

      {/* By Project */}
      <div className="bg-gray-900 rounded-xl border border-gray-800 p-4">
        <h3 className="text-sm font-semibold text-white mb-3">By Project</h3>
        <div className="space-y-2">
          {data.by_project.map((p: any) => {
            const pct = data.total_cost > 0 ? (p.cost / data.total_cost) * 100 : 0;
            return (
              <div key={p.project_id || 'global'} className="flex items-center gap-3">
                <span className="text-xs text-gray-400 w-36 truncate">
                  {p.project_icon} {p.project_name || 'Global'}
                </span>
                <div className="flex-1 bg-gray-800 rounded-full h-2">
                  <div className="bg-green-500 rounded-full h-2" style={{ width: `${Math.max(pct, 1)}%` }} />
                </div>
                <span className="text-xs text-gray-300 w-20 text-right">${p.cost.toFixed(4)}</span>
                <span className="text-xs text-gray-500 w-12 text-right">{p.calls}x</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* By Model */}
      <div className="bg-gray-900 rounded-xl border border-gray-800 p-4">
        <h3 className="text-sm font-semibold text-white mb-3">By Model</h3>
        <div className="space-y-2">
          {data.by_model.map((m: any) => (
            <div key={m.model} className="flex items-center justify-between">
              <span className="text-xs text-gray-400 font-mono">{m.model}</span>
              <div className="flex items-center gap-4">
                <span className="text-xs text-gray-500">{(m.input_tokens / 1000).toFixed(1)}k in / {(m.output_tokens / 1000).toFixed(1)}k out</span>
                <span className="text-xs text-gray-300">${m.cost.toFixed(4)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

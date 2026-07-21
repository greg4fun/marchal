// Model routing (/routing): which model serves which task class. Task classes
// (features) are surfaced from real ai_usage_log usage so unrouted classes are
// visible; routes are editable rows in model_routes.

import { useState } from 'react';
import { useModelRoutes, useSaveModelRoute } from '../../hooks/useAIOperator';

export function ModelRoutingConfig() {
  const { data, isLoading } = useModelRoutes();
  const save = useSaveModelRoute();
  const [editing, setEditing] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [fallback, setFallback] = useState('');

  if (isLoading) return <p className="text-xs text-gray-500 animate-pulse">Loading routes…</p>;

  const routes: any[] = data?.routes ?? [];
  const observed: any[] = data?.observed_features ?? [];
  const routedFeatures = new Set(routes.map((r) => r.feature));
  const unrouted = observed.filter((o) => !routedFeatures.has(o.feature));

  const startEdit = (feature: string, existing?: any) => {
    setEditing(feature);
    setModel(existing?.model || '');
    setFallback(existing?.fallback_model || '');
  };

  const commit = (feature: string) => {
    if (!model.trim()) return;
    save.mutate({ feature, model: model.trim(), fallback_model: fallback.trim() || undefined });
    setEditing(null);
  };

  const Row = ({ feature, existing, usage }: { feature: string; existing?: any; usage?: any }) => (
    <li className="flex items-center gap-3 rounded-xl px-3 py-2 border border-gray-800 bg-gray-900/60">
      <span className="flex-1 min-w-0">
        <span className="block text-[13px] text-gray-200 font-mono truncate">{feature}</span>
        {usage && (
          <span className="block text-[10px] text-gray-600">
            {usage.calls} calls · ${Number(usage.cost || 0).toFixed(2)} (30d window)
          </span>
        )}
      </span>
      {editing === feature ? (
        <span className="flex items-center gap-1.5">
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="model" autoFocus
            className="w-40 bg-gray-950/60 border border-gray-700/70 rounded px-2 py-1 text-[11px] text-gray-200 font-mono focus:outline-none" />
          <input value={fallback} onChange={(e) => setFallback(e.target.value)} placeholder="fallback"
            className="w-32 bg-gray-950/60 border border-gray-700/70 rounded px-2 py-1 text-[11px] text-gray-200 font-mono focus:outline-none" />
          <button onClick={() => commit(feature)} className="text-[11px] text-green-300 px-1.5">save</button>
          <button onClick={() => setEditing(null)} className="text-[11px] text-gray-500 px-1">✕</button>
        </span>
      ) : existing ? (
        <span className="flex items-center gap-2">
          <span className="text-[11px] font-mono" style={{ color: 'var(--mode-accent-text)' }}>{existing.model}</span>
          {existing.fallback_model && <span className="text-[10px] font-mono text-gray-600">↩ {existing.fallback_model}</span>}
          <button onClick={() => startEdit(feature, existing)} className="text-[11px] text-gray-500 hover:text-white">edit</button>
        </span>
      ) : (
        <button
          onClick={() => startEdit(feature)}
          className="text-[11px] font-medium rounded-lg px-2.5 py-1 border border-amber-500/40 text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 transition-colors"
        >
          unrouted — set model
        </button>
      )}
    </li>
  );

  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-[12px] text-gray-500">
        Route routine task classes to cheap models and reserve frontier models for hard reasoning.
        Task classes come from real <code className="text-gray-400">ai_usage_log</code> features.
      </p>
      {unrouted.length > 0 && (
        <div>
          <h3 className="text-[13px] font-semibold text-amber-300 mb-2">Unrouted task classes</h3>
          <ul className="space-y-1.5">{unrouted.map((o) => <Row key={o.feature} feature={o.feature} usage={o} />)}</ul>
        </div>
      )}
      <div>
        <h3 className="text-[13px] font-semibold text-gray-200 mb-2">Routes</h3>
        {routes.length === 0 ? (
          <p className="text-[12px] text-gray-600">No routes configured yet{unrouted.length === 0 ? ' — and no usage observed to route.' : ' — set models on the observed classes above.'}</p>
        ) : (
          <ul className="space-y-1.5">
            {routes.map((r) => <Row key={r.feature} feature={r.feature} existing={r} usage={observed.find((o) => o.feature === r.feature)} />)}
          </ul>
        )}
      </div>
    </div>
  );
}

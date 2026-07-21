// A read-only BOUND value with its source mode badge (spec §7): visually
// distinct from authored fields (tinted, lock icon) so it is always clear
// what is measurement and what is claim. Null value = honest "no data yet
// from [mode]" — never a fabricated number.

const SOURCE_LABEL: Record<string, string> = {
  'ai-operator': 'AI Operator',
  'publisher': 'Publisher',
};

export interface Binding {
  value: any;
  source: string;
  as_of?: string | null;
  detail?: string;
}

export function BoundField({ label, binding, render }: {
  label: string;
  binding: Binding | undefined;
  render?: (value: any) => React.ReactNode;
}) {
  const has = binding && binding.value != null;
  return (
    <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 px-3 py-2">
      <div className="flex items-center gap-1.5">
        <svg className="w-3 h-3 text-sky-400/70 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
        </svg>
        <span className="text-[10px] uppercase tracking-wide text-sky-300/80 flex-1">{label}</span>
        <span className="text-[9px] text-sky-400/60 border border-sky-500/30 rounded px-1 py-px">
          source: {SOURCE_LABEL[binding?.source ?? ''] ?? binding?.source ?? '—'}
        </span>
      </div>
      <div className="mt-1">
        {has ? (
          <span className="text-[13px] text-sky-100 font-medium">{render ? render(binding!.value) : String(binding!.value)}</span>
        ) : (
          <span className="text-[11px] text-gray-500 italic">
            no data yet from {SOURCE_LABEL[binding?.source ?? ''] ?? 'the owning mode'}
          </span>
        )}
        {has && binding?.as_of && <span className="text-[10px] text-sky-400/50 ml-2">as of {String(binding.as_of).slice(0, 10)}</span>}
      </div>
    </div>
  );
}

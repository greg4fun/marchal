import { useEffect, useState } from 'react';

type Props = {
  done: number;
  total: number;
  size?: number;
  stroke?: number;
  label?: string;
};

export function ProgressRing({ done, total, size = 64, stroke = 6, label }: Props) {
  // total <= 0 means "no plan today" — render a neutral ring with just the done count.
  const noPlan = total <= 0;
  const safeTotal = Math.max(1, total);
  const pct = noPlan ? 0 : Math.min(1, done / safeTotal);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = c * pct;
  const isComplete = total > 0 && done >= total;

  const [pulse, setPulse] = useState(false);
  useEffect(() => {
    if (done > 0) {
      setPulse(true);
      const t = setTimeout(() => setPulse(false), 600);
      return () => clearTimeout(t);
    }
  }, [done]);

  return (
    <div className={`relative inline-flex items-center justify-center ${pulse ? 'animate-progress-pulse' : ''}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="rgb(31,41,55)"
          strokeWidth={stroke}
          fill="none"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={isComplete ? 'rgb(34,197,94)' : 'rgb(99,102,241)'}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${dash} ${c - dash}`}
          style={{ transition: 'stroke-dasharray 600ms ease, stroke 300ms ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        {noPlan ? (
          <>
            <div className="text-sm font-bold leading-none text-white">{done}</div>
            <div className="text-[8px] text-gray-500 uppercase tracking-wide mt-0.5">done</div>
          </>
        ) : (
          <>
            <div className={`text-sm font-bold leading-none ${isComplete ? 'text-green-400' : 'text-white'}`}>
              {done}
              <span className="text-gray-500 font-normal">/{total}</span>
            </div>
            {label && <div className="text-[8px] text-gray-500 uppercase tracking-wide mt-0.5">{label}</div>}
          </>
        )}
      </div>
    </div>
  );
}

import type { ReactNode } from 'react';
import type { VcsCommit } from '../../lib/api';

// Lane colors, cycled per column.
const LANE_COLORS = ['#818cf8', '#34d399', '#f472b6', '#fbbf24', '#22d3ee', '#a78bfa', '#fb923c', '#4ade80', '#f87171', '#38bdf8'];
const ROW_H = 30;
const COL_W = 18;
const PAD_X = 14;
const NODE_R = 5;

function truncate(s: string, n: number) { return s.length > n ? s.slice(0, n - 1) + '…' : s; }

// Split git's ref decoration string into colored chips.
function parseRefs(refs: string): { label: string; color: string }[] {
  if (!refs) return [];
  return refs.split(',').map(r => r.trim()).filter(Boolean).map(r => {
    if (r.startsWith('HEAD ->')) return { label: '@ ' + r.replace('HEAD ->', '').trim(), color: '#fcd34d' };
    if (r === 'HEAD') return { label: 'HEAD', color: '#fcd34d' };
    if (r.startsWith('tag:')) return { label: r.replace('tag:', '🏷').trim(), color: '#6ee7b7' };
    if (r.includes('/')) return { label: r, color: '#9ca3af' };       // remote bookmark/branch
    return { label: r, color: '#a5b4fc' };                            // local branch / bookmark
  });
}

// Draws a real commit-graph DAG (nodes + parent edges) from `git log` data.
// Lanes are assigned newest-first (commits arrive in topo order).
export function GitGraphDiagram({ commits }: { commits: VcsCommit[] }) {
  if (!commits.length) return null;

  const indexByHash = new Map<string, number>();
  commits.forEach((c, i) => indexByHash.set(c.h, i));

  // Column (lane) assignment.
  const col: number[] = new Array(commits.length).fill(0);
  const active: (string | null)[] = []; // active[lane] = hash expected to land in that lane next
  const firstFree = () => { let i = 0; while (active[i] != null) i++; return i; };

  for (let i = 0; i < commits.length; i++) {
    const c = commits[i];
    let myCol = active.indexOf(c.h);
    if (myCol === -1) myCol = firstFree();
    col[i] = myCol;
    active[myCol] = null; // placed — free for reassignment to a parent
    c.p.forEach((par, idx) => {
      if (active.indexOf(par) !== -1) return; // parent already expected (merge into existing lane)
      if (idx === 0 && active[myCol] == null) active[myCol] = par; // first parent continues this lane
      else active[firstFree()] = par;
    });
  }

  const maxCol = Math.max(0, ...col);
  const graphW = PAD_X * 2 + maxCol * COL_W;
  const height = commits.length * ROW_H + 16;
  const x = (cc: number) => PAD_X + cc * COL_W;
  const y = (row: number) => 16 + row * ROW_H;
  const color = (cc: number) => LANE_COLORS[cc % LANE_COLORS.length];

  const edges: ReactNode[] = [];
  commits.forEach((c, i) => {
    c.p.forEach((par, k) => {
      const sx = x(col[i]), sy = y(i);
      const j = indexByHash.get(par);
      if (j == null) {
        edges.push(<path key={`${i}-s${k}`} d={`M${sx},${sy} v16`} stroke={color(col[i])} strokeWidth={1.5} fill="none" opacity={0.35} strokeDasharray="2 3" />);
        return;
      }
      const tx = x(col[j]), ty = y(j);
      const d = sx === tx
        ? `M${sx},${sy} L${tx},${ty}`
        : `M${sx},${sy} C${sx},${sy + ROW_H * 0.6} ${tx},${ty - ROW_H * 0.6} ${tx},${ty}`;
      edges.push(<path key={`${i}-${k}`} d={d} stroke={color(col[j])} strokeWidth={1.6} fill="none" />);
    });
  });

  const textX = graphW + 12;
  return (
    <svg width="100%" height={height} style={{ minWidth: textX + 360 }} className="block select-text">
      {edges}
      {commits.map((c, i) => {
        const cx = x(col[i]), cy = y(i);
        const head = /(^|[ ,])HEAD\b/.test(c.refs);
        const refs = parseRefs(c.refs);
        return (
          <g key={c.h}>
            <circle cx={cx} cy={cy} r={NODE_R} fill={color(col[i])} stroke={head ? '#ffffff' : '#0a0a0f'} strokeWidth={head ? 2 : 1.5} />
            <text x={textX} y={cy + 4} fontSize={12} fontFamily="ui-monospace, monospace">
              <tspan fill="#6b7280">{c.h}</tspan>
              {refs.map((r, idx) => <tspan key={idx} dx={7} fill={r.color}>{r.label}</tspan>)}
              <tspan dx={9} fill="#e5e7eb">{truncate(c.s || '(no message)', 72)}</tspan>
              <tspan dx={9} fill="#4b5563">{c.a}{c.d ? ' · ' + c.d : ''}</tspan>
            </text>
          </g>
        );
      })}
    </svg>
  );
}

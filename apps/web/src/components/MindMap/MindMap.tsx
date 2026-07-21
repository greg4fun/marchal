import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDashboard } from '../../hooks/useProjects';

type ViewMode = 'status' | 'group';

const STATUS_COLORS: Record<string, string> = {
  building: '#34d399',
  launched: '#22c55e',
  exploring: '#60a5fa',
  idea: '#a78bfa',
  paused: '#fbbf24',
  parked: '#94a3b8',
  abandoned: '#6b7280',
  hidden: '#374151',
};

const STATUS_ORDER = ['building', 'launched', 'exploring', 'idea', 'paused', 'parked', 'abandoned'];

interface MindNode {
  id: string;
  label: string;
  icon?: string;
  slug?: string;
  color: string;
  children: MindNode[];
  isCenter?: boolean;
  status?: string;
}

export function MindMap() {
  const { data, isLoading } = useDashboard();
  const [viewMode, setViewMode] = useState<ViewMode>('status');
  const navigate = useNavigate();
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 1200, height: 800 });
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);

  useEffect(() => {
    function updateSize() {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        setDimensions({ width: rect.width, height: rect.height });
      }
    }
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    setZoom(z => Math.min(Math.max(z * delta, 0.3), 3));
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button === 0) {
      setDragging(true);
      setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
    }
  }, [pan]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (dragging) {
      setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    }
  }, [dragging, dragStart]);

  const handleMouseUp = useCallback(() => setDragging(false), []);

  if (isLoading) {
    return <div className="flex items-center justify-center h-[calc(100vh-8rem)] text-gray-500">Loading...</div>;
  }

  const projects = data?.projects || [];

  function buildTree(): MindNode {
    if (viewMode === 'status') {
      return buildStatusTree(projects);
    }
    return buildGroupTree(projects);
  }

  const tree = buildTree();
  const cx = dimensions.width / 2;
  const cy = dimensions.height / 2;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-white">Mind Map</h1>
        <div className="flex items-center gap-1 bg-gray-900 rounded-lg border border-gray-800 p-1">
          <button
            onClick={() => setViewMode('status')}
            className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
              viewMode === 'status' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
            }`}
          >
            By Status
          </button>
          <button
            onClick={() => setViewMode('group')}
            className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
              viewMode === 'group' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
            }`}
          >
            By Group
          </button>
        </div>
      </div>

      {/* Legend */}
      <div className="flex items-center gap-4 flex-wrap text-xs">
        {STATUS_ORDER.map(s => (
          <span key={s} className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_COLORS[s] }} />
            <span className="text-gray-400 capitalize">{s}</span>
          </span>
        ))}
      </div>

      <div
        ref={containerRef}
        className="bg-gray-900/50 border border-gray-800 rounded-xl overflow-hidden relative"
        style={{ height: 'calc(100vh - 14rem)', cursor: dragging ? 'grabbing' : 'grab' }}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        <svg
          ref={svgRef}
          width={dimensions.width}
          height={dimensions.height}
          className="select-none"
        >
          <g transform={`translate(${pan.x + cx}, ${pan.y + cy}) scale(${zoom})`}>
            <RenderTree
              node={tree}
              x={0}
              y={0}
              depth={0}
              angle={0}
              spread={Math.PI * 2}
              navigate={navigate}
              hoveredNode={hoveredNode}
              setHoveredNode={setHoveredNode}
            />
          </g>
        </svg>

        {/* Zoom controls */}
        <div className="absolute bottom-4 right-4 flex flex-col gap-1">
          <button
            onClick={() => setZoom(z => Math.min(z * 1.2, 3))}
            className="w-8 h-8 flex items-center justify-center bg-gray-800 rounded-lg text-gray-400 hover:text-white border border-gray-700 text-lg"
          >+</button>
          <button
            onClick={() => setZoom(z => Math.max(z * 0.8, 0.3))}
            className="w-8 h-8 flex items-center justify-center bg-gray-800 rounded-lg text-gray-400 hover:text-white border border-gray-700 text-lg"
          >-</button>
          <button
            onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
            className="w-8 h-8 flex items-center justify-center bg-gray-800 rounded-lg text-gray-400 hover:text-white border border-gray-700 text-xs"
          >Fit</button>
        </div>
      </div>
    </div>
  );
}

// ─── Tree builders ──────────────────────────────────────

function buildStatusTree(projects: any[]): MindNode {
  const byStatus = new Map<string, any[]>();
  for (const p of projects) {
    const list = byStatus.get(p.status) || [];
    list.push(p);
    byStatus.set(p.status, list);
  }

  const children: MindNode[] = [];
  for (const status of STATUS_ORDER) {
    const items = byStatus.get(status);
    if (!items || items.length === 0) continue;
    children.push({
      id: `status-${status}`,
      label: `${status.charAt(0).toUpperCase() + status.slice(1)} (${items.length})`,
      color: STATUS_COLORS[status],
      status,
      children: items.map(p => ({
        id: p.id,
        label: p.name,
        icon: p.icon,
        slug: p.slug,
        color: STATUS_COLORS[p.status] || '#6b7280',
        status: p.status,
        children: [],
      })),
    });
  }

  return {
    id: 'root',
    label: 'My Startups',
    color: '#6366f1',
    isCenter: true,
    children,
  };
}

function buildGroupTree(projects: any[]): MindNode {
  const parentMap = new Map<string, any>();
  const childrenMap = new Map<string, any[]>();
  const standalone: any[] = [];

  for (const p of projects) {
    if (p.child_count > 0 || projects.some((c: any) => c.parent_id === p.id)) {
      parentMap.set(p.id, p);
    }
  }

  for (const p of projects) {
    if (p.parent_id && parentMap.has(p.parent_id)) {
      const list = childrenMap.get(p.parent_id) || [];
      list.push(p);
      childrenMap.set(p.parent_id, list);
    } else if (!parentMap.has(p.id)) {
      standalone.push(p);
    }
  }

  const children: MindNode[] = [];

  // Parent groups
  for (const [pid, parent] of parentMap) {
    const kids = childrenMap.get(pid) || [];
    children.push({
      id: parent.id,
      label: parent.name,
      icon: parent.icon,
      slug: parent.slug,
      color: STATUS_COLORS[parent.status] || '#6b7280',
      status: parent.status,
      children: kids.map(c => ({
        id: c.id,
        label: c.name,
        icon: c.icon,
        slug: c.slug,
        color: STATUS_COLORS[c.status] || '#6b7280',
        status: c.status,
        children: [],
      })),
    });
  }

  // Standalone projects
  for (const p of standalone) {
    children.push({
      id: p.id,
      label: p.name,
      icon: p.icon,
      slug: p.slug,
      color: STATUS_COLORS[p.status] || '#6b7280',
      status: p.status,
      children: [],
    });
  }

  return {
    id: 'root',
    label: 'My Startups',
    color: '#6366f1',
    isCenter: true,
    children,
  };
}

// ─── SVG Rendering ──────────────────────────────────────

interface RenderProps {
  node: MindNode;
  x: number;
  y: number;
  depth: number;
  angle: number;
  spread: number;
  navigate: (path: string) => void;
  hoveredNode: string | null;
  setHoveredNode: (id: string | null) => void;
}

function RenderTree({ node, x, y, depth, angle, spread, navigate, hoveredNode, setHoveredNode }: RenderProps) {
  const isHovered = hoveredNode === node.id;
  const childCount = node.children.length;

  // Radius per depth level
  const radii = [0, 200, 380, 500];
  const radius = radii[Math.min(depth + 1, radii.length - 1)];

  // Calculate child positions
  const childPositions = node.children.map((child, i) => {
    const childAngle = childCount === 1
      ? angle
      : angle - spread / 2 + (spread / (childCount - 1)) * i;
    const cx = x + Math.cos(childAngle) * radius;
    const cy = y + Math.sin(childAngle) * radius;
    const childSpread = spread / Math.max(childCount, 1) * 0.9;
    return { child, cx, cy, childAngle, childSpread };
  });

  return (
    <g>
      {/* Lines from this node to children */}
      {childPositions.map(({ child, cx: childX, cy: childY }) => {
        const midX = (x + childX) / 2;
        const midY = (y + childY) / 2;
        // Slight curve
        const perpX = -(childY - y) * 0.1;
        const perpY = (childX - x) * 0.1;
        return (
          <path
            key={`line-${child.id}`}
            d={`M ${x} ${y} Q ${midX + perpX} ${midY + perpY} ${childX} ${childY}`}
            fill="none"
            stroke={child.color}
            strokeWidth={depth === 0 ? 2.5 : 1.5}
            strokeOpacity={hoveredNode && hoveredNode !== child.id && hoveredNode !== node.id ? 0.15 : 0.5}
            className="transition-all duration-200"
          />
        );
      })}

      {/* Render children recursively */}
      {childPositions.map(({ child, cx: childX, cy: childY, childAngle, childSpread }) => (
        <RenderTree
          key={child.id}
          node={child}
          x={childX}
          y={childY}
          depth={depth + 1}
          angle={childAngle}
          spread={childSpread}
          navigate={navigate}
          hoveredNode={hoveredNode}
          setHoveredNode={setHoveredNode}
        />
      ))}

      {/* This node */}
      {node.isCenter ? (
        <CenterNode x={x} y={y} node={node} />
      ) : (
        <ProjectNode
          x={x}
          y={y}
          node={node}
          depth={depth}
          isHovered={isHovered}
          onHover={() => setHoveredNode(node.id)}
          onLeave={() => setHoveredNode(null)}
          onClick={() => node.slug && navigate(`/project/${node.slug}`)}
        />
      )}
    </g>
  );
}

function CenterNode({ x, y, node }: { x: number; y: number; node: MindNode }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <circle r={45} fill="#1e1b4b" stroke="#6366f1" strokeWidth={3} />
      <text
        textAnchor="middle"
        dominantBaseline="middle"
        fill="white"
        fontSize={13}
        fontWeight={700}
      >
        {node.label}
      </text>
    </g>
  );
}

function ProjectNode({
  x, y, node, depth, isHovered, onHover, onLeave, onClick,
}: {
  x: number; y: number; node: MindNode; depth: number;
  isHovered: boolean; onHover: () => void; onLeave: () => void; onClick: () => void;
}) {
  const isLeaf = node.children.length === 0;
  const isBranch = depth === 1 && !isLeaf;
  const nodeRadius = isBranch ? 32 : isLeaf ? 6 : 20;

  return (
    <g
      transform={`translate(${x}, ${y})`}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      onClick={onClick}
      style={{ cursor: node.slug ? 'pointer' : 'default' }}
      className="transition-all duration-200"
    >
      {/* Glow on hover */}
      {isHovered && (
        <circle r={nodeRadius + 8} fill={node.color} opacity={0.15} />
      )}

      {/* Node circle */}
      <circle
        r={nodeRadius}
        fill={isBranch ? `${node.color}20` : isLeaf ? node.color : `${node.color}30`}
        stroke={node.color}
        strokeWidth={isHovered ? 2.5 : isBranch ? 2 : 1.5}
        opacity={isHovered ? 1 : 0.9}
      />

      {/* Icon for leaf nodes */}
      {isLeaf && node.icon && (
        <text
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={12}
          dy={-14}
        >
          {node.icon}
        </text>
      )}

      {/* Branch label (status group or parent project) */}
      {isBranch && (
        <>
          {node.icon && (
            <text textAnchor="middle" dominantBaseline="middle" fontSize={16} dy={-4}>
              {node.icon}
            </text>
          )}
          <text
            textAnchor="middle"
            dominantBaseline="middle"
            fill="white"
            fontSize={10}
            fontWeight={600}
            dy={node.icon ? 12 : 0}
          >
            {truncate(node.label, 16)}
          </text>
        </>
      )}

      {/* Leaf label */}
      {isLeaf && (
        <text
          textAnchor="middle"
          dominantBaseline="middle"
          fill={isHovered ? 'white' : '#d1d5db'}
          fontSize={isHovered ? 11 : 10}
          fontWeight={isHovered ? 600 : 400}
          dy={node.icon ? 6 : 0}
        >
          {truncate(node.label, 20)}
        </text>
      )}

      {/* Non-leaf, non-branch (depth 1 with children) */}
      {!isLeaf && !isBranch && (
        <text
          textAnchor="middle"
          dominantBaseline="middle"
          fill="white"
          fontSize={9}
          fontWeight={500}
        >
          {truncate(node.label, 14)}
        </text>
      )}
    </g>
  );
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.substring(0, max - 1) + '...' : s;
}

// Now/Next strip (spec §10): at most three pills from the current mode's own
// queue, rendered in the annunciation header. Empty queue renders nothing —
// no placeholder noise.

import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useMode } from './ModeContext';
import { useModeQueue } from './queues';

export function NowNextStrip() {
  const { mode } = useMode();
  const items = useModeQueue(mode);
  if (!mode || items.length === 0) return null;

  return (
    <div className="hidden md:flex items-center gap-1.5 min-w-0">
      {items.map((item) => (
        <motion.span key={item.id} layout transition={{ duration: 0.15 }}>
          <Link
            to={item.to}
            className="flex items-center gap-1.5 px-2 py-1 rounded-full border text-[11px] max-w-[220px] transition-colors hover:bg-gray-800/60"
            style={{ borderColor: 'var(--mode-accent-border)' }}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${item.urgency === 'now' ? 'animate-pulse' : ''}`}
              style={{ background: item.urgency === 'now' ? 'var(--mode-accent)' : 'var(--mode-accent-border)' }}
            />
            <span className="text-gray-300 truncate">{item.label}</span>
          </Link>
        </motion.span>
      ))}
    </div>
  );
}

import { useEffect, useState } from 'react';

type Burst = { id: number; x: number; y: number };

export function triggerCelebration(x: number, y: number) {
  window.dispatchEvent(new CustomEvent('launchpad:celebrate', { detail: { x, y } }));
}

export function CelebrationLayer() {
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [soundOn] = useState<boolean>(() => {
    try { return localStorage.getItem('launchpad:celebrateSound') === '1'; } catch { return false; }
  });

  useEffect(() => {
    function onCelebrate(e: Event) {
      const { x, y } = (e as CustomEvent).detail || { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      const id = Date.now() + Math.random();
      setBursts(b => [...b, { id, x, y }]);
      setTimeout(() => setBursts(b => b.filter(burst => burst.id !== id)), 1100);
      if (soundOn) playPing();
    }
    window.addEventListener('launchpad:celebrate', onCelebrate);
    return () => window.removeEventListener('launchpad:celebrate', onCelebrate);
  }, [soundOn]);

  return (
    <div className="pointer-events-none fixed inset-0 z-[100]">
      {bursts.map(b => (
        <div key={b.id} className="absolute" style={{ left: b.x, top: b.y, transform: 'translate(-50%, -50%)' }}>
          {Array.from({ length: 12 }).map((_, i) => {
            const angle = (i / 12) * Math.PI * 2;
            const dist = 60 + Math.random() * 30;
            const dx = Math.cos(angle) * dist;
            const dy = Math.sin(angle) * dist;
            const colors = ['#34d399', '#fbbf24', '#60a5fa', '#f472b6', '#a78bfa'];
            const color = colors[i % colors.length];
            return (
              <span
                key={i}
                className="absolute block w-1.5 h-1.5 rounded-full animate-particle-fly"
                style={{
                  backgroundColor: color,
                  // Pass per-particle dx/dy through CSS vars
                  ['--dx' as any]: `${dx}px`,
                  ['--dy' as any]: `${dy}px`,
                }}
              />
            );
          })}
          <span className="absolute text-2xl animate-burst-bounce" style={{ transform: 'translate(-50%, -50%)' }}>&#10003;</span>
        </div>
      ))}
    </div>
  );
}

function playPing() {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    g.connect(ctx.destination);
    o.frequency.setValueAtTime(880, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.12);
    g.gain.setValueAtTime(0.12, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    o.start();
    o.stop(ctx.currentTime + 0.3);
  } catch {}
}

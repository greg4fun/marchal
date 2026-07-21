import { useEffect, useState, useCallback } from 'react';

const STORAGE_KEY = 'launchpad:activeTask';

type ActiveTask = {
  id: string;
  title: string;
  projectName?: string;
  projectIcon?: string;
  areaId?: string | null;
  areaName?: string;
  areaColor?: string;
  priority?: string;
  startedAt: number;
};

function readStorage(): ActiveTask | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStorage(task: ActiveTask | null) {
  try {
    if (task) localStorage.setItem(STORAGE_KEY, JSON.stringify(task));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

export function useActiveTask() {
  const [active, setActive] = useState<ActiveTask | null>(() => readStorage());

  useEffect(() => {
    function onStorage(e: StorageEvent) {
      if (e.key === STORAGE_KEY) setActive(readStorage());
    }
    function onCustom() {
      setActive(readStorage());
    }
    window.addEventListener('storage', onStorage);
    window.addEventListener('launchpad:activeTask:changed', onCustom);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('launchpad:activeTask:changed', onCustom);
    };
  }, []);

  const start = useCallback((task: Omit<ActiveTask, 'startedAt'>) => {
    const next: ActiveTask = { ...task, startedAt: Date.now() };
    writeStorage(next);
    setActive(next);
    window.dispatchEvent(new CustomEvent('launchpad:activeTask:changed'));
  }, []);

  const clear = useCallback(() => {
    writeStorage(null);
    setActive(null);
    window.dispatchEvent(new CustomEvent('launchpad:activeTask:changed'));
  }, []);

  return { active, start, clear };
}

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

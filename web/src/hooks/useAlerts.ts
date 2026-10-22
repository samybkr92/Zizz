import { useCallback, useEffect, useRef, useState } from 'react';

const KEY = 'zizz_alerts';

export interface Alert {
  id: string;
  base: string;
  quote: string;
  /** Fire when the rate crosses this level in `direction`. */
  level: number;
  direction: 'above' | 'below';
  createdAt: number;
  firedAt?: number;
}

function load(): Alert[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Rate alerts, evaluated against the live price stream in the browser.
 *
 * Kept client-side on purpose: there is no delivery channel to push to, so an alert only
 * means anything while the tab is open, and storing it server-side would imply otherwise.
 */
export function useAlerts(rateOf: (base: string, quote: string) => number) {
  const [alerts, setAlerts] = useState<Alert[]>(load);
  const [fired, setFired] = useState<Alert[]>([]);
  // Avoid re-firing the same alert on every tick while the level stays crossed.
  const seen = useRef<Set<string>>(new Set());

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(alerts)); } catch { /* not persisted */ }
  }, [alerts]);

  useEffect(() => {
    const pending = alerts.filter(a => !a.firedAt && !seen.current.has(a.id));
    if (!pending.length) return;
    const hits: Alert[] = [];
    for (const a of pending) {
      const rate = rateOf(a.base, a.quote);
      if (!rate) continue;
      const crossed = a.direction === 'above' ? rate >= a.level : rate <= a.level;
      if (crossed) { seen.current.add(a.id); hits.push({ ...a, firedAt: Date.now() }); }
    }
    if (hits.length) {
      setAlerts(prev => prev.map(a => hits.find(h => h.id === a.id) ?? a));
      setFired(prev => [...hits, ...prev].slice(0, 20));
    }
  }, [alerts, rateOf]);

  const add = useCallback((base: string, quote: string, level: number, direction: 'above' | 'below') => {
    setAlerts(prev => [
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, base, quote, level, direction, createdAt: Date.now() },
      ...prev,
    ]);
  }, []);

  const remove = useCallback((id: string) => {
    seen.current.delete(id);
    setAlerts(prev => prev.filter(a => a.id !== id));
  }, []);

  return { alerts, fired, add, remove };
}

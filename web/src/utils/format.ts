import { CURRENCY_TABLE } from '../data/currencies';

/** Digits a currency actually uses for its minor unit. */
export function decimalsOf(code: string): number {
  return CURRENCY_TABLE[code]?.decimals ?? 2;
}

export function num(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

/** An amount shown with its currency's own precision. */
export function amount(value: number, code: string): string {
  return num(value, decimalsOf(code));
}

/** A balance, abbreviated once it stops fitting in a tile. */
export function compact(value: number, code: string): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${num(value / 1_000_000_000, 2)}B`;
  if (abs >= 1_000_000) return `${num(value / 1_000_000, 2)}M`;
  if (abs >= 100_000) return `${num(value / 1_000, 1)}K`;
  return amount(value, code);
}

/** A rate needs more digits the smaller it is. */
export function rate(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '—';
  if (value >= 1000) return num(value, 2);
  if (value >= 1) return num(value, 4);
  if (value >= 0.0001) return num(value, 6);
  return value.toExponential(3);
}

export function pct(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return `${value >= 0 ? '+' : ''}${num(value, 2)}%`;
}

export function timeOf(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function dateTimeOf(ts: number): string {
  return new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

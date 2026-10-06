import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Shared market/account data for the terminal.
 *
 * Prices arrive over SSE so quotes move without polling; wallets, trades and the rate card
 * are refetched on an interval and after every trade. Every fetch is tolerant of the API
 * being briefly unavailable — the terminal keeps showing the last good values instead of
 * emptying itself.
 */

export const API: string = import.meta.env.VITE_API_URL ?? '';

export interface Wallet {
  currency: string;
  balance: number;
  name: string;
  symbol: string;
  decimals: number;
  usd_value: number;
  main_value: number;
  dzd_value: number;
  is_main: boolean;
}

export interface Rate {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  dzd: number;
  usd: number;
  parallel: boolean;
  officialUnitsPerUsd: number | null;
  premiumPct: number | null;
}

export interface Trade {
  id: string;
  from_currency: string;
  to_currency: string;
  from_amount: number;
  to_amount: number;
  rate: number;
  usd_volume: number;
  created_at: number;
}

export interface Quote {
  pair: string;
  base: string;
  quote: string;
  price: number;
  change24h: number;
  dayHigh: number;
  dayLow: number;
  spark: number[];
}

export interface Candle {
  time: number; open: number; high: number; low: number; close: number; volume: number;
}

export interface MarketState {
  wallets: Wallet[];
  totals: { usd: number; main: number; dzd: number };
  rates: Rate[];
  trades: Trade[];
  quotes: Quote[];
  prices: Record<string, number>;
  weeklyUsed: number;
  weeklyLimit: number;
  ready: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

function authHeaders(token: string | null): HeadersInit {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function getJson<T>(url: string, token: string | null): Promise<T | null> {
  try {
    const r = await fetch(url, { headers: authHeaders(token) });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

export function useMarket(token: string | null): MarketState {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [totals, setTotals] = useState({ usd: 0, main: 0, dzd: 0 });
  const [rates, setRates] = useState<Rate[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [weeklyUsed, setWeeklyUsed] = useState(0);
  const [weeklyLimit, setWeeklyLimit] = useState(10_000);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  // Re-arm on every mount: StrictMode mounts, unmounts and remounts, and without the
  // reassignment the cleanup from the first pass leaves this false forever, so every
  // fetch below bails out and the terminal never leaves its loading state.
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refresh = useCallback(async () => {
    const [w, r, t, q] = await Promise.all([
      getJson<{ wallets: Wallet[]; total_usd: number; total_main: number; total_dzd: number }>(`${API}/api/wallets`, token),
      getJson<{ rates: Rate[] }>(`${API}/api/rates`, token),
      getJson<{ trades: Trade[]; weeklyUsed: number; weeklyLimit: number }>(`${API}/api/trades?limit=50`, token),
      getJson<{ quotes: Quote[] }>(`${API}/api/quotes`, token),
    ]);
    if (!mounted.current) return;

    if (w) {
      setWallets(w.wallets);
      setTotals({ usd: w.total_usd, main: w.total_main, dzd: w.total_dzd });
    }
    if (r) setRates(r.rates);
    if (t) { setTrades(t.trades); setWeeklyUsed(t.weeklyUsed); setWeeklyLimit(t.weeklyLimit); }
    if (q) setQuotes(q.quotes);

    // Only an outright failure of every call counts as an outage worth surfacing.
    setError(!w && !r && !t && !q ? 'Market data is unavailable. Retrying.' : null);
    setReady(true);
  }, [token]);

  useEffect(() => {
    if (!token) { setReady(true); return; }
    void refresh();
    const id = setInterval(() => void refresh(), 8_000);
    return () => clearInterval(id);
  }, [token, refresh]);

  // Live prices over SSE, with the polling above as the safety net if the stream drops.
  useEffect(() => {
    if (!token) return;
    let source: EventSource | null = null;
    try {
      source = new EventSource(`${API}/api/prices/stream`);
      source.addEventListener('tick', (ev: MessageEvent<string>) => {
        try {
          const data = JSON.parse(ev.data) as { prices: Record<string, number> };
          if (mounted.current) setPrices(data.prices);
        } catch { /* ignore a malformed frame */ }
      });
    } catch { /* stream unsupported; polling still covers it */ }
    return () => source?.close();
  }, [token]);

  return { wallets, totals, rates, trades, quotes, prices, weeklyUsed, weeklyLimit, ready, error, refresh };
}

/** Units of `to` per 1 unit of `from`, from the live SSE price snapshot. */
export function liveRate(prices: Record<string, number>, from: string, to: string): number | null {
  const a = prices[from], b = prices[to];
  if (!a || !b) return null;
  return a / b;
}

export async function fetchCandles(base: string, quote: string, tf: string, limit = 120): Promise<Candle[]> {
  const data = await getJson<{ candles: Candle[] }>(`${API}/api/candles?base=${base}&quote=${quote}&tf=${tf}&limit=${limit}`, null);
  return data?.candles ?? [];
}

export async function fetchQuotePreview(
  from: string, to: string, amount: number,
): Promise<{ mid: number; rate: number; receive: number | null; change24h: number } | null> {
  return getJson(`${API}/api/quote?from=${from}&to=${to}&amount=${amount}`, null);
}

/**
 * Zizz — Market engine (MongoDB version).
 * Mid prices follow a mean-reverting random walk.
 * Candles are upserted into MongoDB (fx_candles collection).
 * Prices broadcast to SSE clients every TICK_MS.
 */
import {
  ANCHOR_PRICES, CURRENCIES, CHART_PAIRS, TICK_MS, TF_MS, TIMEFRAMES,
  VOL_MULT, type Currency, type Timeframe,
} from './config.ts';
import { candles, type CandleDoc } from './db.ts';

export interface Candle {
  time: number; open: number; high: number; low: number; close: number; volume: number;
}

export interface PairQuote {
  pair: string; base: Currency; quote: Currency;
  price: number; change24h: number; dayHigh: number; dayLow: number; spark: number[];
}

/* ------------------------------------------------------------------ */
/* Prices                                                              */
/* ------------------------------------------------------------------ */

const prices:  Record<Currency, number> = { ...ANCHOR_PRICES };
const anchors: Record<Currency, number> = { ...ANCHOR_PRICES };

const TICK_VOL   = 0.00014;
const TICK_KAPPA = 0.0002;

function gauss(): number {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export const usdPrice   = (cur: Currency) => prices[cur];
export const midRate    = (from: Currency, to: Currency) => prices[from] / prices[to];
export const snapshotPrices = (): Record<Currency, number> => ({ ...prices });

/* ------------------------------------------------------------------ */
/* Candles (MongoDB)                                                   */
/* ------------------------------------------------------------------ */

const LEGS: Currency[] = ['EUR', 'GBP', 'CHF', 'DZD'];

function bucketOf(ts: number, tf: Timeframe): number {
  return Math.floor(ts / TF_MS[tf]) * TF_MS[tf];
}

async function recordLeg(base: Currency, price: number, ts: number): Promise<void> {
  const coll = candles();
  for (const tf of TIMEFRAMES) {
    const bucket = bucketOf(ts, tf);
    await coll.findOneAndUpdate(
      { base, quote: 'USD', tf, bucket },
      {
        $max: { high: price },
        $min: { low: price },
        $set: { close: price },
        $inc: { ticks: 1 },
        $setOnInsert: { open: price },
      },
      { upsert: true },
    );
  }
}

async function legRows(base: Currency, tf: Timeframe, limit: number): Promise<CandleDoc[]> {
  return candles()
    .find({ base, quote: 'USD', tf })
    .sort({ bucket: -1 })
    .limit(limit)
    .toArray();
}

export async function pairCandles(
  base: Currency, quote: Currency, tf: Timeframe, limit: number,
): Promise<Candle[]> {
  if (base === quote) return [];
  const rowsA = base  === 'USD' ? [] : await legRows(base,  tf, limit + 1);
  const rowsB = quote === 'USD' ? [] : await legRows(quote, tf, limit + 1);

  const map = new Map<number, { a?: CandleDoc; b?: CandleDoc }>();
  for (const r of rowsA) map.set(r.bucket, { ...(map.get(r.bucket) ?? {}), a: r });
  for (const r of rowsB) map.set(r.bucket, { ...(map.get(r.bucket) ?? {}), b: r });

  const buckets = [...map.keys()].sort((x, y) => x - y).slice(-limit);
  const out: Candle[] = [];
  for (const bucket of buckets) {
    const { a, b } = map.get(bucket)!;
    const av = a ?? { open: 1, high: 1, low: 1, close: 1, ticks: 1 };
    const bv = b ?? { open: 1, high: 1, low: 1, close: 1, ticks: 1 };
    out.push({
      time:   bucket,
      open:   av.open  / bv.open,
      close:  av.close / bv.close,
      high:   Math.max(av.open, av.high, av.close) / Math.min(bv.open, bv.low, bv.close),
      low:    Math.min(av.open, av.low,  av.close) / Math.max(bv.open, bv.high, bv.close),
      volume: Math.min(av.ticks, bv.ticks),
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 24h stats + sparklines                                              */
/* ------------------------------------------------------------------ */

const quoteCache = new Map<string, PairQuote>();
let quoteCacheAt = 0;

async function buildQuotes(): Promise<void> {
  const now = Date.now();
  for (const p of CHART_PAIRS) {
    const key   = `${p.base}/${p.quote}`;
    const hourly = await pairCandles(p.base, p.quote, '1h', 25);
    const daily  = await pairCandles(p.base, p.quote, '1d', 2);
    const price  = midRate(p.base, p.quote);
    const ref    = hourly.length >= 2 ? hourly[hourly.length - 2].close : price;
    const change = ref === 0 ? 0 : (price / ref - 1) * 100;
    const day    = daily.length ? daily[daily.length - 1] : null;
    quoteCache.set(key, {
      pair: key, base: p.base, quote: p.quote, price, change24h: change,
      dayHigh: day ? Math.max(day.high, price) : price,
      dayLow:  day ? Math.min(day.low,  price) : price,
      spark:   hourly.slice(-24).map(c => c.close).concat([price]),
    });
  }
  quoteCacheAt = now;
}

export function quotes(): PairQuote[] {
  return CHART_PAIRS.map(p => quoteCache.get(`${p.base}/${p.quote}`)!).filter(Boolean);
}
export function quoteFor(base: Currency, quote: Currency): PairQuote | null {
  return quoteCache.get(`${base}/${quote}`) ?? null;
}

/* ------------------------------------------------------------------ */
/* SSE                                                                 */
/* ------------------------------------------------------------------ */

type SseClient = { res: import('express').Response };
const clients = new Set<SseClient>();

export function addClient(res: import('express').Response): () => void {
  const client: SseClient = { res };
  clients.add(client);
  return () => clients.delete(client);
}

function broadcast(): void {
  if (clients.size === 0) return;
  const payload = JSON.stringify({ ts: Date.now(), prices: snapshotPrices() });
  for (const c of clients) {
    try   { c.res.write(`event: tick\ndata: ${payload}\n\n`); }
    catch { clients.delete(c); }
  }
}

/* ------------------------------------------------------------------ */
/* Tick loop                                                           */
/* ------------------------------------------------------------------ */

let timer: ReturnType<typeof setInterval> | null = null;

function tick(): void {
  const now = Date.now();
  for (const cur of CURRENCIES) {
    if (cur === 'USD') continue;
    const p = prices[cur];
    const z = gauss() * VOL_MULT[cur];
    const revert = TICK_KAPPA * (Math.log(anchors[cur]) - Math.log(p));
    prices[cur] = p * Math.exp(TICK_VOL * z + revert);
    recordLeg(cur, prices[cur], now).catch(() => { /* non-fatal */ });
  }
  if (Date.now() - quoteCacheAt > 60_000) buildQuotes().catch(() => { /* non-fatal */ });
  broadcast();
}

export function startMarket(): void {
  if (timer) return;
  seedIfNeeded().then(() => buildQuotes());
  timer = setInterval(tick, TICK_MS);
}

export function stopMarket(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

/* ------------------------------------------------------------------ */
/* Historical seeding                                                  */
/* ------------------------------------------------------------------ */

const SEED: Record<Timeframe, { buckets: number; sigma: number; kappa: number; stepMs: number }> = {
  '1m': { buckets: 48 * 60,   sigma: 0.00077, kappa: 0.006, stepMs: TF_MS['1m'] },
  '1h': { buckets: 180 * 24,  sigma: 0.0035,  kappa: 0.05,  stepMs: TF_MS['1h'] },
  '1d': { buckets: 1095,      sigma: 0.006,   kappa: 0.03,  stepMs: TF_MS['1d'] },
};

async function seedLeg(base: Currency, tf: Timeframe): Promise<void> {
  const cfg    = SEED[tf];
  const mult   = VOL_MULT[base];
  const anchor = anchors[base];
  const now    = Date.now();
  const currentBucket = bucketOf(now, tf);

  const docs: CandleDoc[] = [];
  let p = 1;
  let bucket = currentBucket - cfg.buckets * cfg.stepMs;

  for (let i = 0; i <= cfg.buckets; i++) {
    const open  = p;
    const close = open * Math.exp(cfg.sigma * mult * gauss() - cfg.kappa * Math.log(open));
    const wick  = Math.abs(gauss()) * cfg.sigma * mult * 0.45;
    const high  = Math.max(open, close) * Math.exp(wick);
    const low   = Math.min(open, close) * Math.exp(-wick * (0.6 + Math.random() * 0.8));
    docs.push({ base, quote: 'USD', tf, bucket, open, high, low, close, ticks: 6 + Math.floor(Math.random() * 20) });
    p = close;
    bucket += cfg.stepMs;
  }

  const scale = anchor / p;
  const ops   = docs.map(d => ({
    updateOne: {
      filter: { base: d.base, quote: 'USD', tf: d.tf, bucket: d.bucket },
      update: { $setOnInsert: { open: d.open * scale, high: d.high * scale, low: d.low * scale, close: d.close * scale, ticks: d.ticks } },
      upsert: true,
    },
  }));

  if (ops.length > 0) await candles().bulkWrite(ops, { ordered: false });
}

async function seedIfNeeded(): Promise<void> {
  const n = await candles().countDocuments();
  if (n > 0) return;
  const t0 = Date.now();
  for (const leg of LEGS) {
    for (const tf of TIMEFRAMES) {
      await seedLeg(leg, tf);
    }
  }
  console.log(`[market] seeded history in ${Date.now() - t0}ms`);
}

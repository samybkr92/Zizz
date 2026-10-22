/**
 * Zizz — market engine.
 *
 * Every currency's mid price is a mean-reverting random walk around its parallel-market
 * anchor. Candles are aggregated in memory, which makes chart reads synchronous and cheap,
 * and flushed to MongoDB periodically so history survives a restart. Prices are broadcast
 * to SSE clients on every tick.
 *
 * Only USD legs are stored (price of 1 unit in USD). Any cross is derived by dividing two
 * legs, so N currencies cost N series instead of N^2.
 */
import {
  ANCHOR_PRICES, CURRENCIES, CHART_PAIRS, MAJOR_CURRENCIES, TICK_MS, TF_MS, TIMEFRAMES,
  VOL_MULT, type Currency, type Timeframe,
} from './config.ts';
import { candles as candlesColl, type CandleDoc } from './db.ts';

export interface Candle {
  time: number; open: number; high: number; low: number; close: number; volume: number;
}

export interface PairQuote {
  pair: string; base: Currency; quote: Currency;
  price: number; change24h: number; dayHigh: number; dayLow: number; spark: number[];
}

/* ------------------------------------------------------------------ */
/* Prices                                                             */
/* ------------------------------------------------------------------ */

const prices: Record<Currency, number> = { ...ANCHOR_PRICES };
const anchors: Record<Currency, number> = { ...ANCHOR_PRICES };

const TICK_VOL = 0.00014;
const TICK_KAPPA = 0.0002;

function gauss(): number {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export const usdPrice = (cur: Currency): number => prices[cur] ?? ANCHOR_PRICES[cur] ?? 0;

/** Units of `to` per 1 unit of `from`, at the live parallel mid. */
export function midRate(from: Currency, to: Currency): number {
  const a = usdPrice(from), b = usdPrice(to);
  if (!a || !b) return 0;
  return a / b;
}

export const snapshotPrices = (): Record<Currency, number> => ({ ...prices });

/* ------------------------------------------------------------------ */
/* In-memory candle store                                            */
/* ------------------------------------------------------------------ */

/**
 * Currencies that keep deep history, because they are charted or widely held.
 * Everything else keeps a shorter window so memory stays bounded across 147 currencies.
 */
const DEEP_LEGS = new Set<Currency>([
  ...MAJOR_CURRENCIES,
  ...CHART_PAIRS.flatMap(p => [p.base, p.quote]),
]);

const DEEP_CAP: Record<Timeframe, number> = { '1m': 1440, '1h': 720, '1d': 730 };
const SHALLOW_CAP: Record<Timeframe, number> = { '1m': 120, '1h': 168, '1d': 180 };

const capFor = (cur: Currency, tf: Timeframe): number =>
  (DEEP_LEGS.has(cur) ? DEEP_CAP : SHALLOW_CAP)[tf];

/** `${currency}|${tf}` -> candles, oldest first. */
const store = new Map<string, Candle[]>();
/** Buckets changed since the last DB flush. */
const dirty = new Set<string>();

const key = (cur: Currency, tf: Timeframe) => `${cur}|${tf}`;
const bucketOf = (ts: number, tf: Timeframe) => Math.floor(ts / TF_MS[tf]) * TF_MS[tf];

function series(cur: Currency, tf: Timeframe): Candle[] {
  const k = key(cur, tf);
  let s = store.get(k);
  if (!s) { s = []; store.set(k, s); }
  return s;
}

/** Fold one price observation into the current bucket of every timeframe. */
function record(cur: Currency, price: number, ts: number): void {
  for (const tf of TIMEFRAMES) {
    const s = series(cur, tf);
    const bucket = bucketOf(ts, tf);
    const last = s[s.length - 1];
    if (last && last.time === bucket) {
      last.high = Math.max(last.high, price);
      last.low = Math.min(last.low, price);
      last.close = price;
      last.volume += 1;
    } else {
      s.push({ time: bucket, open: price, high: price, low: price, close: price, volume: 1 });
      const cap = capFor(cur, tf);
      if (s.length > cap) s.splice(0, s.length - cap);
    }
    dirty.add(`${cur}|${tf}|${bucket}`);
  }
}

/** Build a cross series by dividing two USD legs bucket by bucket. */
export function pairCandles(base: Currency, quote: Currency, tf: Timeframe, limit: number): Candle[] {
  if (base === quote) return [];
  const a = base === 'USD' ? null : series(base, tf);
  const b = quote === 'USD' ? null : series(quote, tf);
  if (!a && !b) return [];

  const unit: Candle = { time: 0, open: 1, high: 1, low: 1, close: 1, volume: 1 };
  const byBucket = new Map<number, { a?: Candle; b?: Candle }>();
  for (const c of a ?? []) byBucket.set(c.time, { ...(byBucket.get(c.time) ?? {}), a: c });
  for (const c of b ?? []) byBucket.set(c.time, { ...(byBucket.get(c.time) ?? {}), b: c });

  // A bucket is only a real cross when both legs have a candle in it. Substituting the
  // unit candle for a missing leg invents a price on the wrong scale — EUR/DZD came out
  // at ~1.08 instead of ~245 for any bucket DZD had not reached yet, which poisoned both
  // the chart and the 24h change derived from it.
  const needA = base !== 'USD';
  const needB = quote !== 'USD';
  const buckets = [...byBucket.keys()]
    .filter(t => {
      const e = byBucket.get(t)!;
      return (!needA || e.a) && (!needB || e.b);
    })
    .sort((x, y) => x - y)
    .slice(-limit);
  return buckets.map(time => {
    const { a: av = unit, b: bv = unit } = byBucket.get(time)!;
    return {
      time,
      open: av.open / bv.open,
      close: av.close / bv.close,
      high: Math.max(av.open, av.high, av.close) / Math.min(bv.open, bv.low, bv.close),
      low: Math.min(av.open, av.low, av.close) / Math.max(bv.open, bv.high, bv.close),
      volume: Math.min(av.volume, bv.volume),
    };
  });
}

/* ------------------------------------------------------------------ */
/* Quotes (24h stats + sparkline)                                     */
/* ------------------------------------------------------------------ */

const quoteCache = new Map<string, PairQuote>();

/** Quote for any cross, computed on demand from the in-memory series. */
export function buildQuote(base: Currency, quote: Currency): PairQuote {
  const hourly = pairCandles(base, quote, '1h', 25);
  const daily = pairCandles(base, quote, '1d', 2);
  const price = midRate(base, quote);
  // 24h means 24h: the oldest close in the 25-bucket hourly window, not the previous
  // hour. With fewer than two buckets there is no day to compare against yet.
  const ref = hourly.length >= 2 ? hourly[0].close : 0;
  const change24h = ref > 0 && Number.isFinite(ref) ? (price / ref - 1) * 100 : 0;
  const day = daily.length ? daily[daily.length - 1] : null;
  return {
    pair: `${base}/${quote}`, base, quote, price, change24h,
    dayHigh: day ? Math.max(day.high, price) : price,
    dayLow: day ? Math.min(day.low, price) : price,
    spark: hourly.slice(-24).map(c => c.close).concat([price]),
  };
}

function refreshQuotes(): void {
  for (const p of CHART_PAIRS) quoteCache.set(`${p.base}/${p.quote}`, buildQuote(p.base, p.quote));
}

export function quotes(): PairQuote[] {
  if (quoteCache.size === 0) refreshQuotes();
  return CHART_PAIRS.map(p => quoteCache.get(`${p.base}/${p.quote}`)!).filter(Boolean);
}

export function quoteFor(base: Currency, quote: Currency): PairQuote | null {
  if (base === quote) return null;
  return quoteCache.get(`${base}/${quote}`) ?? buildQuote(base, quote);
}

/* ------------------------------------------------------------------ */
/* SSE                                                                */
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
    try { c.res.write(`event: tick\ndata: ${payload}\n\n`); }
    catch { clients.delete(c); }
  }
}

/* ------------------------------------------------------------------ */
/* Tick loop                                                          */
/* ------------------------------------------------------------------ */

let timer: ReturnType<typeof setInterval> | null = null;
let flushTimer: ReturnType<typeof setInterval> | null = null;
let ticks = 0;

function tick(): void {
  const now = Date.now();
  for (const cur of CURRENCIES) {
    if (cur === 'USD') continue;
    const p = prices[cur];
    const z = gauss() * (VOL_MULT[cur] ?? 0.7);
    const revert = TICK_KAPPA * (Math.log(anchors[cur]) - Math.log(p));
    prices[cur] = p * Math.exp(TICK_VOL * z + revert);
    record(cur, prices[cur], now);
  }
  // Quotes are only read by the UI; recomputing every 10 ticks is plenty.
  if (ticks++ % 10 === 0) refreshQuotes();
  broadcast();
}

export function startMarket(): void {
  if (timer) return;
  void hydrate().then(() => {
    refreshQuotes();
    timer = setInterval(tick, TICK_MS);
    flushTimer = setInterval(() => void flush(), 30_000);
  });
}

export function stopMarket(): void {
  if (timer) clearInterval(timer);
  if (flushTimer) clearInterval(flushTimer);
  timer = null;
  flushTimer = null;
}

/* ------------------------------------------------------------------ */
/* Persistence                                                        */
/* ------------------------------------------------------------------ */

/** Write every bucket touched since the last flush. */
async function flush(): Promise<void> {
  if (dirty.size === 0) return;
  const pending = [...dirty];
  dirty.clear();
  const ops: Parameters<ReturnType<typeof candlesColl>['bulkWrite']>[0][number][] = [];
  for (const id of pending) {
    const [cur, tf, bucketStr] = id.split('|');
    const bucket = Number(bucketStr);
    const c = series(cur, tf as Timeframe).find(x => x.time === bucket);
    if (!c) continue;
    ops.push({
      updateOne: {
        filter: { base: cur, quote: 'USD', tf, bucket },
        update: { $set: { open: c.open, high: c.high, low: c.low, close: c.close, ticks: c.volume } },
        upsert: true,
      },
    } as never);
  }
  if (ops.length === 0) return;
  try { await candlesColl().bulkWrite(ops, { ordered: false }); }
  catch { /* history is best-effort; the in-memory store stays authoritative */ }
}

/** Load persisted history, then synthesise anything still missing. */
async function hydrate(): Promise<void> {
  const t0 = Date.now();
  let loaded = 0;
  try {
    for (const cur of CURRENCIES) {
      if (cur === 'USD') continue;
      for (const tf of TIMEFRAMES) {
        const rows = await candlesColl()
          .find({ base: cur, quote: 'USD', tf })
          .sort({ bucket: -1 })
          .limit(capFor(cur, tf))
          .toArray();
        if (rows.length === 0) continue;
        const s = series(cur, tf);
        s.length = 0;
        for (const r of rows.slice().sort((x, y) => x.bucket - y.bucket)) {
          s.push({ time: r.bucket, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.ticks ?? 1 });
        }
        loaded += rows.length;
      }
    }
  } catch { /* fall through to seeding */ }

  let seeded = 0;
  for (const cur of CURRENCIES) {
    if (cur === 'USD') continue;
    for (const tf of TIMEFRAMES) {
      if (series(cur, tf).length > 0) continue;
      seedLeg(cur, tf);
      seeded++;
    }
  }
  console.log(`[market] history ready in ${Date.now() - t0}ms (loaded ${loaded} candles, seeded ${seeded} series)`);
  if (seeded > 0) void flush();
}

const SEED: Record<Timeframe, { sigma: number; kappa: number }> = {
  '1m': { sigma: 0.00077, kappa: 0.006 },
  '1h': { sigma: 0.0035, kappa: 0.05 },
  '1d': { sigma: 0.006, kappa: 0.03 },
};

/** Synthesise a plausible history ending exactly at the currency's anchor price. */
function seedLeg(cur: Currency, tf: Timeframe): void {
  const cfg = SEED[tf];
  const mult = VOL_MULT[cur] ?? 0.7;
  const anchor = anchors[cur];
  const stepMs = TF_MS[tf];
  const count = capFor(cur, tf);
  const endBucket = bucketOf(Date.now(), tf);

  const raw: Candle[] = [];
  let p = 1;
  for (let i = 0; i < count; i++) {
    const open = p;
    const close = open * Math.exp(cfg.sigma * mult * gauss() - cfg.kappa * Math.log(open));
    const wick = Math.abs(gauss()) * cfg.sigma * mult * 0.45;
    raw.push({
      time: endBucket - (count - 1 - i) * stepMs,
      open,
      high: Math.max(open, close) * Math.exp(wick),
      low: Math.min(open, close) * Math.exp(-wick * (0.6 + Math.random() * 0.8)),
      close,
      volume: 6 + Math.floor(Math.random() * 20),
    });
    p = close;
  }

  // Scale so the final close equals the anchor, keeping the walk's shape.
  const scale = anchor / p;
  const s = series(cur, tf);
  s.length = 0;
  for (const c of raw) {
    s.push({ ...c, open: c.open * scale, high: c.high * scale, low: c.low * scale, close: c.close * scale });
  }
  for (const c of s) dirty.add(`${cur}|${tf}|${c.time}`);
}

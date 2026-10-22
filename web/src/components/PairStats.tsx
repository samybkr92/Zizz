import { useMemo } from 'react';
import type { Candle, Quote } from '../hooks/useMarket';
import { CURRENCY_TABLE } from '../data/currencies';
import { num, pct, rate as fmtRate } from '../utils/format';
import styles from './PairStats.module.css';

/**
 * Depth panel under the chart: session statistics, where the last price sits in the
 * 24h range, the street-vs-bank gap for the quote currency, and a conversion ladder.
 *
 * Everything is derived from the candles already loaded for the chart and the quote
 * the stream already publishes, so the panel adds no further requests.
 */
interface Props {
  base: string;
  quote: string;
  candles: Candle[];
  quoteData: Quote | undefined;
  timeframe: string;
  onTrade: () => void;
}

const LADDER = [1, 10, 100, 1_000, 10_000];

export default function PairStats({ base, quote, candles, quoteData, timeframe, onTrade }: Props) {
  const stats = useMemo(() => {
    if (!candles.length) return null;
    const first = candles[0];
    const last = candles[candles.length - 1];
    const highs = candles.map(c => c.high);
    const lows = candles.map(c => c.low);
    const high = Math.max(...highs);
    const low = Math.min(...lows);
    const sessionChange = first.open > 0 ? (last.close / first.open - 1) * 100 : 0;
    // Mean absolute candle body, a plain stand-in for realised volatility.
    const vol = candles.reduce((acc, c) => acc + (c.open > 0 ? Math.abs(c.close / c.open - 1) : 0), 0)
      / candles.length * 100;
    return { first, last, high, low, sessionChange, vol, count: candles.length };
  }, [candles]);

  const price = quoteData?.price ?? stats?.last.close ?? 0;
  const dayHigh = quoteData?.dayHigh ?? stats?.high ?? 0;
  const dayLow = quoteData?.dayLow ?? stats?.low ?? 0;
  const span = dayHigh - dayLow;
  // Where the last print sits between the day's extremes, for the range marker.
  const posPct = span > 0 ? Math.min(100, Math.max(0, ((price - dayLow) / span) * 100)) : 50;

  const quoteInfo = CURRENCY_TABLE[quote];
  const baseInfo = CURRENCY_TABLE[base];
  const bankGap = quoteInfo?.officialUnitsPerUsd && baseInfo
    ? (quoteInfo.unitsPerUsd / quoteInfo.officialUnitsPerUsd - 1) * 100
    : null;
  const bankPrice = quoteInfo?.officialUnitsPerUsd && baseInfo
    ? (quoteInfo.officialUnitsPerUsd / baseInfo.unitsPerUsd)
    : null;

  if (!stats) return null;

  return (
    <section className={styles.wrap}>
      <div className={styles.head}>
        <h2 className={styles.title}>{base}/{quote} depth</h2>
        <span className={styles.sub}>{stats.count} × {timeframe} candles</span>
      </div>

      <div className={styles.statGrid}>
        <Stat label="LAST" value={fmtRate(price)} />
        <Stat
          label={`${timeframe.toUpperCase()} SESSION`}
          value={pct(stats.sessionChange)}
          tone={stats.sessionChange >= 0 ? 'up' : 'down'}
        />
        <Stat label="24H HIGH" value={fmtRate(dayHigh)} />
        <Stat label="24H LOW" value={fmtRate(dayLow)} />
        <Stat label="SESSION OPEN" value={fmtRate(stats.first.open)} />
        <Stat label="MEAN BODY" value={`${num(stats.vol, 3)}%`} />
      </div>

      <div className={styles.rangeBlock}>
        <div className={styles.rangeTop}>
          <span className={styles.rangeEnd}>{fmtRate(dayLow)}</span>
          <span className={styles.rangeLabel}>24H RANGE</span>
          <span className={styles.rangeEnd}>{fmtRate(dayHigh)}</span>
        </div>
        <div className={styles.rangeTrack}>
          <div className={styles.rangeFill} style={{ width: `${posPct}%` }} />
          <div className={styles.rangeMark} style={{ left: `${posPct}%` }} />
        </div>
      </div>

      <div className={styles.lower}>
        <div className={styles.ladder}>
          <div className={styles.ladderHead}>
            <span>{base}</span>
            <span>{quote}</span>
          </div>
          {LADDER.map(n => (
            <div key={n} className={styles.ladderRow}>
              <span className={styles.ladderFrom}>{num(n, 0)}</span>
              <span className={styles.ladderTo}>{num(n * price, price > 100 ? 0 : 2)}</span>
            </div>
          ))}
        </div>

        <div className={styles.side}>
          {bankGap !== null && bankPrice !== null ? (
            <div className={styles.gapBox}>
              <span className={styles.gapLabel}>STREET VS OFFICIAL {quote}</span>
              <span className={styles.gapVal}>+{num(bankGap, 1)}%</span>
              <div className={styles.gapRow}>
                <span>Official</span><span>{fmtRate(bankPrice)}</span>
              </div>
              <div className={styles.gapRow}>
                <span>Street</span><span className={styles.gapStreet}>{fmtRate(price)}</span>
              </div>
              <p className={styles.gapNote}>
                The bank would give you {num(((bankPrice / price) * 100), 1)}% of the street
                value on this pair.
              </p>
            </div>
          ) : (
            <div className={styles.gapBox}>
              <span className={styles.gapLabel}>BENCHMARK</span>
              <span className={styles.gapVal}>Market</span>
              <p className={styles.gapNote}>
                {quote} has no parallel premium — the street rate and the interbank rate agree.
              </p>
            </div>
          )}
          <button className={styles.tradeBtn} onClick={onTrade}>
            Trade {quote} into {base}
          </button>
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'up' | 'down' }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={`${styles.statVal} ${tone === 'up' ? styles.up : tone === 'down' ? styles.down : ''}`}>
        {value}
      </span>
    </div>
  );
}

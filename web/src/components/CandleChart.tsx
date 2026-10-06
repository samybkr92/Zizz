import { useMemo, useState } from 'react';
import type { Candle } from '../hooks/useMarket';
import { rate as fmtRate } from '../utils/format';
import styles from './CandleChart.module.css';

/**
 * Candlestick chart for one cross, drawn from real engine candles.
 *
 * Up candles are hollow white, down candles filled grey — the monochrome equivalent of
 * green/red. Hovering reads out the OHLC of the candle under the cursor rather than
 * relying on a tooltip library.
 */

const W = 720;
const H = 260;
const PAD_R = 54;
const PAD_B = 22;

export default function CandleChart({
  candles, pair, timeframe,
}: {
  candles: Candle[];
  pair: string;
  timeframe: string;
}) {
  const [hover, setHover] = useState<number | null>(null);

  const geometry = useMemo(() => {
    if (candles.length === 0) return null;
    const lows = candles.map(c => c.low);
    const highs = candles.map(c => c.high);
    const min = Math.min(...lows);
    const max = Math.max(...highs);
    const span = max - min || max * 0.01 || 1;
    // A little headroom so wicks never touch the frame.
    const lo = min - span * 0.08;
    const hi = max + span * 0.08;
    const plotW = W - PAD_R;
    const plotH = H - PAD_B;
    const step = plotW / candles.length;
    const y = (price: number) => plotH - ((price - lo) / (hi - lo)) * plotH;
    return { lo, hi, step, plotW, plotH, y, bodyW: Math.max(1.2, step * 0.6) };
  }, [candles]);

  if (!geometry) {
    return <div className={styles.empty}>No price history for {pair} yet.</div>;
  }

  const { lo, hi, step, plotW, plotH, y, bodyW } = geometry;
  const last = candles[candles.length - 1];
  const shown = hover !== null ? candles[hover] : last;
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map(f => lo + (hi - lo) * f);

  const timeLabel = (ts: number) =>
    timeframe === '1d'
      ? new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' })
      : new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <div className={styles.wrap}>
      <div className={styles.readout} role="status" aria-live="polite">
        <span className={styles.readoutPair}>{pair}</span>
        {(['open', 'high', 'low', 'close'] as const).map(k => (
          <span key={k} className={styles.readoutItem}>
            <span className={styles.readoutKey}>{k.charAt(0).toUpperCase()}</span>
            {fmtRate(shown[k])}
          </span>
        ))}
        <span className={styles.readoutTime}>{timeLabel(shown.time)}</span>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={styles.svg}
        role="img"
        aria-label={`${pair} candlestick chart, ${timeframe} candles, last close ${fmtRate(last.close)}`}
        onMouseLeave={() => setHover(null)}
      >
        {gridLines.map((price, i) => (
          <g key={i}>
            <line x1={0} y1={y(price)} x2={plotW} y2={y(price)} stroke="#1c1c1c" strokeWidth={1} />
            <text x={plotW + 7} y={y(price) + 3.5} className={styles.axisLabel}>{fmtRate(price)}</text>
          </g>
        ))}

        {candles.map((c, i) => {
          const x = i * step + step / 2;
          const up = c.close >= c.open;
          const top = y(Math.max(c.open, c.close));
          const height = Math.max(1.2, Math.abs(y(c.open) - y(c.close)));
          return (
            <g key={c.time} className={hover === i ? styles.candleHover : undefined}>
              <rect
                x={i * step} y={0} width={step} height={plotH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
              />
              <line x1={x} y1={y(c.high)} x2={x} y2={y(c.low)} stroke={up ? '#e8e8e8' : '#6a6a6a'} strokeWidth={1} />
              <rect
                x={x - bodyW / 2} y={top} width={bodyW} height={height}
                fill={up ? '#0a0a0a' : '#6a6a6a'}
                stroke={up ? '#ffffff' : '#6a6a6a'}
                strokeWidth={1}
              />
            </g>
          );
        })}

        <line
          x1={0} y1={y(last.close)} x2={plotW} y2={y(last.close)}
          stroke="#ffffff" strokeWidth={0.8} strokeDasharray="4 4" opacity={0.55}
        />
        <rect x={plotW + 2} y={y(last.close) - 9} width={PAD_R - 4} height={18} fill="#ffffff" rx={2} />
        <text x={plotW + 7} y={y(last.close) + 4} className={styles.lastLabel}>{fmtRate(last.close)}</text>

        {candles
          .filter((_, i) => i % Math.max(1, Math.ceil(candles.length / 6)) === 0)
          .map((c, i) => (
            <text key={c.time} x={i * Math.max(1, Math.ceil(candles.length / 6)) * step} y={H - 6} className={styles.axisLabel}>
              {timeLabel(c.time)}
            </text>
          ))}
      </svg>
    </div>
  );
}

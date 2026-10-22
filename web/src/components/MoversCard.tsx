import type { Quote } from '../hooks/useMarket';
import { pct, rate as fmtRate } from '../utils/format';
import styles from './MoversCard.module.css';

/**
 * Compact movers list for the exchange column: the pairs that moved most in either
 * direction, each one a shortcut into the chart for that cross.
 */
export default function MoversCard({
  quotes, ready, onPick,
}: {
  quotes: Quote[];
  ready: boolean;
  onPick: (base: string, quote: string) => void;
}) {
  const movers = [...quotes]
    .filter(q => Number.isFinite(q.change24h))
    .sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h))
    .slice(0, 7);

  return (
    <section className={styles.card}>
      <header className={styles.head}>
        <h2 className={styles.title}>Market movers</h2>
        <span className={styles.count}>24h</span>
      </header>

      {!ready && <p className={styles.muted}>Loading quotes</p>}
      {ready && movers.length === 0 && <p className={styles.muted}>No quotes yet.</p>}

      {movers.length > 0 && (
        <ul className={styles.list}>
          {movers.map(q => {
            const lo = Math.min(...q.spark);
            const hi = Math.max(...q.spark);
            const span = hi - lo;
            // Inline sparkline: cheap enough to draw per row, and it shows shape, not just sign.
            const pts = q.spark.length > 1
              ? q.spark.map((v, i) => {
                  const x = (i / (q.spark.length - 1)) * 100;
                  const y = span > 0 ? 24 - ((v - lo) / span) * 20 - 2 : 12;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                }).join(' ')
              : '';
            return (
              <li key={q.pair}>
                <button className={styles.row} onClick={() => onPick(q.base, q.quote)}>
                  <span className={styles.pair}>{q.pair}</span>
                  {pts && (
                    <svg className={styles.spark} viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
                      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.2" />
                    </svg>
                  )}
                  <span className={styles.price}>{fmtRate(q.price)}</span>
                  <span className={q.change24h >= 0 ? styles.up : styles.down}>{pct(q.change24h)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

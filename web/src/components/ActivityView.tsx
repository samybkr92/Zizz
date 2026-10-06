import type { Quote, Trade } from '../hooks/useMarket';
import { amount as fmtAmount, dateTimeOf, num, pct, rate as fmtRate } from '../utils/format';
import { IconMarkets } from './Icons';
import styles from './ActivityView.module.css';

/** Trade history and the weekly allowance, both read from the account's real records. */
export default function ActivityView({
  trades, quotes, weeklyUsed, weeklyLimit, ready, onChart,
}: {
  trades: Trade[];
  quotes: Quote[];
  weeklyUsed: number;
  weeklyLimit: number;
  ready: boolean;
  onChart: (base: string, quote: string) => void;
}) {
  const share = weeklyLimit > 0 ? Math.min(100, (weeklyUsed / weeklyLimit) * 100) : 0;
  const volume = trades.reduce((sum, t) => sum + t.usd_volume, 0);

  return (
    <div className={styles.grid}>
      <section className={styles.card}>
        <header className={styles.head}>
          <h2 className={styles.title}>Trade history</h2>
          <span className={styles.count}>{trades.length} {trades.length === 1 ? 'fill' : 'fills'}</span>
        </header>

        {!ready && <p className={styles.muted}>Loading activity</p>}
        {ready && trades.length === 0 && (
          <p className={styles.muted}>No trades yet. Your fills will appear here with the rate each one executed at.</p>
        )}

        {trades.length > 0 && (
          <ul className={styles.list}>
            {trades.map(t => (
              <li key={t.id} className={styles.row}>
                <div className={styles.pair}>
                  <span className={styles.pairText}>{t.from_currency} to {t.to_currency}</span>
                  <span className={styles.when}>{dateTimeOf(t.created_at)}</span>
                </div>
                <div className={styles.legs}>
                  <span className={styles.out}>&minus;{fmtAmount(t.from_amount, t.from_currency)} {t.from_currency}</span>
                  <span className={styles.in}>+{fmtAmount(t.to_amount, t.to_currency)} {t.to_currency}</span>
                </div>
                <div className={styles.rateCell}>
                  <span className={styles.rateVal}>{fmtRate(t.rate)}</span>
                  <span className={styles.rateLabel}>fill rate</span>
                </div>
                <button
                  className={styles.chartBtn}
                  onClick={() => onChart(t.from_currency, t.to_currency)}
                  title={`Chart ${t.from_currency}/${t.to_currency}`}
                >
                  <IconMarkets size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className={styles.side}>
        <section className={styles.card}>
          <h2 className={styles.title}>Weekly allowance</h2>
          <div className={styles.meterValue}>
            {num(weeklyUsed, 2)} <span className={styles.meterOf}>of {num(weeklyLimit, 0)} USD</span>
          </div>
          <div className={styles.meter} role="img" aria-label={`${num(share, 0)} percent of the weekly allowance used`}>
            <span className={styles.meterFill} style={{ width: `${Math.max(1, share)}%` }} />
          </div>
          <dl className={styles.stats}>
            <div><dt>Remaining</dt><dd>{num(Math.max(0, weeklyLimit - weeklyUsed), 2)} USD</dd></div>
            <div><dt>Used</dt><dd>{num(share, 1)}%</dd></div>
            <div><dt>Lifetime volume</dt><dd>{num(volume, 2)} USD</dd></div>
          </dl>
          <p className={styles.note}>
            The allowance counts the USD notional of every exchange in either direction and resets at the start of each week.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.title}>24h movers</h2>
          {quotes.length === 0 && <p className={styles.muted}>Waiting for quotes</p>}
          <ul className={styles.moverList}>
            {[...quotes].sort((a, b) => b.change24h - a.change24h).slice(0, 8).map(q => (
              <li key={q.pair}>
                <button className={styles.mover} onClick={() => onChart(q.base, q.quote)}>
                  <span className={styles.moverPair}>{q.pair}</span>
                  <span className={styles.moverPrice}>{fmtRate(q.price)}</span>
                  <span className={q.change24h >= 0 ? styles.moverUp : styles.moverDown}>{pct(q.change24h)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

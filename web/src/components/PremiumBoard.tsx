import type { Rate } from '../hooks/useMarket';
import { num } from '../utils/format';
import styles from './PremiumBoard.module.css';

/**
 * Where the street and the official rate disagree most.
 *
 * This is the platform's whole premise expressed as a ranking: the currencies whose
 * parallel rate has broken furthest from the posted bank rate, and what that gap is
 * worth on a round amount.
 */
export default function PremiumBoard({
  rates, mainCurrency, onPick,
}: {
  rates: Rate[];
  /** The holder's own currency, kept on the board even when it is not top-ranked. */
  mainCurrency: string;
  onPick: (code: string) => void;
}) {
  const withPremium = rates
    .filter(r => r.premiumPct !== null && r.premiumPct > 0.5)
    .sort((a, b) => (b.premiumPct ?? 0) - (a.premiumPct ?? 0));

  const top = withPremium.slice(0, 8);
  // Collapsed economies dominate this ranking, so the account's own currency can fall off
  // a board that is supposed to be about its market. Pin it rather than hide it.
  const own = withPremium.find(r => r.code === mainCurrency);
  const ranked = own && !top.includes(own) ? [...top, own] : top;

  const widest = ranked[0]?.premiumPct ?? 1;

  return (
    <section className={styles.card}>
      <header className={styles.head}>
        <h2 className={styles.title}>Widest street premiums</h2>
        <span className={styles.count}>{ranked.length} of {rates.length}</span>
      </header>

      {ranked.length === 0 && <p className={styles.muted}>Loading rate table.</p>}

      {ranked.length > 0 && (
        <>
          <ul className={styles.list}>
            {ranked.map(r => {
              const pctVal = r.premiumPct ?? 0;
              // Bar is relative to the widest gap on the board, not to 100%.
              const width = Math.max(4, (pctVal / widest) * 100);
              return (
                <li key={r.code}>
                  <button
                    className={`${styles.row} ${r.code === mainCurrency ? styles.rowOwn : ''}`}
                    onClick={() => onPick(r.code)}
                  >
                    <span className={styles.code}>
                      {r.code}
                      {r.code === mainCurrency && <span className={styles.yours}>YOURS</span>}
                      <span className={styles.name}>{r.name}</span>
                    </span>
                    <span className={styles.bar}>
                      <span className={styles.fill} style={{ width: `${width}%` }} />
                    </span>
                    <span className={styles.pct}>+{num(pctVal, 1)}%</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className={styles.note}>
            Premium of the street rate over the posted official rate. A currency with no
            gap is quoted at the interbank rate and is left off this board.
          </p>
        </>
      )}
    </section>
  );
}

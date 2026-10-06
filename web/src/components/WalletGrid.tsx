import { useMemo, useState } from 'react';
import type { Wallet } from '../hooks/useMarket';
import { amount as fmtAmount, compact, num, pct } from '../utils/format';
import { IconMarkets, IconSwap } from './Icons';
import styles from './WalletGrid.module.css';

/**
 * The holder's wallets, valued live.
 *
 * Funded wallets lead; empty hard-currency wallets are collapsed behind a toggle so the
 * eighteen that open with the account do not bury the two that have money in them.
 */
export default function WalletGrid({
  wallets, totals, mainCurrency, ready, onSell, onChart,
}: {
  wallets: Wallet[];
  totals: { usd: number; main: number; dzd: number };
  mainCurrency: string;
  ready: boolean;
  onSell: (code: string) => void;
  onChart: (code: string) => void;
}) {
  const [showEmpty, setShowEmpty] = useState(false);

  const { funded, empty } = useMemo(() => ({
    funded: wallets.filter(w => w.balance > 0),
    empty: wallets.filter(w => w.balance <= 0),
  }), [wallets]);

  if (!ready) return <section className={styles.card}><p className={styles.loading}>Loading wallets</p></section>;

  const shown = showEmpty ? [...funded, ...empty] : funded;

  return (
    <section className={styles.card}>
      <header className={styles.head}>
        <h2 className={styles.title}>Wallets</h2>
        <span className={styles.count}>{funded.length} funded of {wallets.length}</span>
      </header>

      <div className={styles.totals}>
        <div className={styles.total}>
          <span className={styles.totalLabel}>Total in {mainCurrency}</span>
          <span className={styles.totalValue}>{fmtAmount(totals.main, mainCurrency)}</span>
        </div>
        <div className={styles.totalSplit}>
          <div><span className={styles.totalLabel}>USD</span><span className={styles.totalSub}>{num(totals.usd, 2)}</span></div>
          <div><span className={styles.totalLabel}>Street DA</span><span className={styles.totalSub}>{num(totals.dzd, 0)}</span></div>
        </div>
      </div>

      <ul className={styles.list}>
        {shown.length === 0 && <li className={styles.empty}>No funded wallets yet.</li>}
        {shown.map(w => {
          const share = totals.usd > 0 ? (w.usd_value / totals.usd) * 100 : 0;
          return (
            <li key={w.currency} className={`${styles.row} ${w.is_main ? styles.rowMain : ''}`}>
              <div className={styles.badge} aria-hidden="true">{w.symbol.slice(0, 3)}</div>
              <div className={styles.info}>
                <div className={styles.code}>
                  {w.currency}
                  {w.is_main && <span className={styles.mainTag}>main</span>}
                </div>
                <div className={styles.name}>{w.name}</div>
              </div>
              <div className={styles.values}>
                <div className={styles.balance}>{compact(w.balance, w.currency)}</div>
                <div className={styles.secondary}>
                  {w.currency === mainCurrency ? `${num(w.dzd_value, 0)} DA` : `${fmtAmount(w.main_value, mainCurrency)} ${mainCurrency}`}
                </div>
              </div>
              <div className={styles.share} title={`${pct(share)} of portfolio`}>
                <span className={styles.shareBar} style={{ width: `${Math.max(2, Math.min(100, share))}%` }} />
              </div>
              <div className={styles.actions}>
                <button className={styles.action} onClick={() => onSell(w.currency)} disabled={w.balance <= 0} title={`Exchange ${w.currency}`}>
                  <IconSwap size={14} />
                </button>
                <button className={styles.action} onClick={() => onChart(w.currency)} title={`Chart ${w.currency}`}>
                  <IconMarkets size={14} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {empty.length > 0 && (
        <button className={styles.toggle} onClick={() => setShowEmpty(v => !v)}>
          {showEmpty ? 'Hide' : 'Show'} {empty.length} empty {empty.length === 1 ? 'wallet' : 'wallets'}
        </button>
      )}
    </section>
  );
}

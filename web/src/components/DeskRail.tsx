import type { Rate, Wallet } from '../hooks/useMarket';
import { amount as fmtAmount, num, rate as fmtRate } from '../utils/format';
import styles from './DeskRail.module.css';

/**
 * Context rail beside the desk conversation.
 *
 * The desk answers questions about the account and the market, so the things it reasons
 * over belong on screen next to it: what is held, what the biggest street-vs-bank gaps
 * are, and what to ask next.
 */
export default function DeskRail({
  wallets, rates, totalUsd, mainCurrency, onAsk,
}: {
  wallets: Wallet[];
  rates: Rate[];
  totalUsd: number;
  mainCurrency: string;
  onAsk: (prompt: string) => void;
}) {
  const funded = wallets.filter(w => w.balance > 0).sort((a, b) => b.usd_value - a.usd_value);
  const premium = rates
    .filter(r => r.premiumPct !== null && r.premiumPct > 0)
    .sort((a, b) => (b.premiumPct ?? 0) - (a.premiumPct ?? 0))
    .slice(0, 6);

  const prompts = [
    `Convert 10,000 ${mainCurrency} to EUR`,
    'Which currency gained most today?',
    'What is my portfolio worth in USD?',
    'Where is the widest street premium right now?',
  ];

  return (
    <aside className={styles.rail}>
      <section className={styles.card}>
        <header className={styles.head}>
          <h3 className={styles.title}>Your book</h3>
          <span className={styles.count}>{num(totalUsd, 2)} USD</span>
        </header>
        {funded.length === 0 && <p className={styles.muted}>No funded wallets yet.</p>}
        <ul className={styles.list}>
          {funded.slice(0, 6).map(w => (
            <li key={w.currency} className={styles.row}>
              <span className={styles.code}>{w.currency}</span>
              <span className={styles.val}>{fmtAmount(w.balance, w.currency)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.card}>
        <header className={styles.head}>
          <h3 className={styles.title}>Widest premiums</h3>
          <span className={styles.count}>vs bank</span>
        </header>
        {premium.length === 0 && <p className={styles.muted}>Loading rates.</p>}
        <ul className={styles.list}>
          {premium.map(r => (
            <li key={r.code} className={styles.row}>
              <span className={styles.code}>{r.code}</span>
              <span className={styles.dim}>{fmtRate(r.dzd)}</span>
              <span className={styles.prem}>+{num(r.premiumPct ?? 0, 1)}%</span>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.card}>
        <header className={styles.head}>
          <h3 className={styles.title}>Ask the desk</h3>
        </header>
        <div className={styles.prompts}>
          {prompts.map(q => (
            <button key={q} className={styles.prompt} onClick={() => onAsk(q)}>{q}</button>
          ))}
        </div>
      </section>
    </aside>
  );
}

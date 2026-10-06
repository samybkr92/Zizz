import { CURRENCY_TABLE } from '../data/currencies';
import { amount as fmtAmount, num } from '../utils/format';
import { IconChip, IconContactless } from './Icons';
import { LogoMark } from './Logo';
import styles from './VirtualCard.module.css';

/**
 * The account's primary card, denominated in the holder's own country currency.
 * The balance shown is the live main-wallet balance, with its street value in dinars
 * underneath so the purchasing-power basis stays visible.
 */
export default function VirtualCard({
  holder, country, currency, balance, dzdValue,
}: {
  holder: string;
  country: string;
  currency: string;
  balance: number;
  dzdValue: number;
}) {
  const meta = CURRENCY_TABLE[currency];
  return (
    <div className={styles.card}>
      <div className={styles.grain} aria-hidden="true" />

      <div className={styles.top}>
        <div>
          <div className={styles.brand}>
            <LogoMark size={15} />
            <span>ZIZZ</span>
          </div>
          <div className={styles.tier}>Primary account</div>
        </div>
        <IconContactless size={18} />
      </div>

      <div className={styles.balanceBlock}>
        <div className={styles.balanceLabel}>{currency} balance</div>
        <div className={styles.balance}>
          <span className={styles.symbol}>{meta?.symbol ?? currency}</span>
          {fmtAmount(balance, currency)}
        </div>
        <div className={styles.sub}>{num(dzdValue, 0)} DA at the street rate</div>
      </div>

      <div className={styles.bottom}>
        <IconChip size={30} />
        <div className={styles.meta}>
          <div className={styles.holder}>{holder.toUpperCase()}</div>
          <div className={styles.country}>{country} · {meta?.name ?? currency}</div>
        </div>
      </div>
    </div>
  );
}

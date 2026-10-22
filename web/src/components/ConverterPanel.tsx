import { useMemo, useState } from 'react';
import CurrencyPicker from './CurrencyPicker';
import { CURRENCY_TABLE, MAJOR_CURRENCIES } from '../data/currencies';
import { amount as fmtAmount, num } from '../utils/format';
import styles from './ConverterPanel.module.css';

/**
 * One amount, priced across every major at once.
 *
 * The exchange ticket answers "what do I get for this trade". This answers the question
 * that comes first — what is this money worth everywhere — and shows what a bank would
 * hand over for the same amount wherever the currency carries a parallel premium.
 */
export default function ConverterPanel({
  prices, mainCurrency, onTrade,
}: {
  prices: Record<string, number>;
  mainCurrency: string;
  onTrade: (from: string, to: string) => void;
}) {
  const [from, setFrom] = useState(mainCurrency);
  const [raw, setRaw] = useState('1000');
  const [showAll, setShowAll] = useState(false);

  const value = Number(raw.replace(/[^\d.]/g, '')) || 0;
  const usdPer = (code: string) => prices[code] ?? 0;

  const targets = useMemo(() => {
    const codes = showAll
      ? Object.keys(CURRENCY_TABLE)
      : (MAJOR_CURRENCIES as readonly string[]);
    const fromUsd = usdPer(from);
    if (fromUsd <= 0) return [];
    const usdValue = value * fromUsd;
    return codes
      .filter(c => c !== from && usdPer(c) > 0)
      .map(code => {
        const info = CURRENCY_TABLE[code];
        const street = usdValue / usdPer(code);
        // What the same money buys at the official peg, where one exists.
        const official = info?.officialUnitsPerUsd
          ? usdValue * info.officialUnitsPerUsd
          : null;
        return { code, name: info?.name ?? code, street, official };
      })
      // MAJOR_CURRENCIES is already ordered by how much the product cares about each one,
      // so keep it. Sorting by converted size just floats the small-unit currencies —
      // JPY and the Scandinavian crowns — above the ones anyone actually looks for.
      .sort((a, b) => (showAll
        ? a.code.localeCompare(b.code)
        : codes.indexOf(a.code) - codes.indexOf(b.code)));
  }, [from, value, prices, showAll]);

  const usdTotal = value * usdPer(from);

  return (
    <section className={styles.card}>
      <header className={styles.head}>
        <h2 className={styles.title}>Converter</h2>
        <span className={styles.count}>
          {usdTotal > 0 ? `${num(usdTotal, 2)} USD` : 'enter an amount'}
        </span>
      </header>

      <div className={styles.inputRow}>
        <CurrencyPicker id="conv-from" label="Convert from" value={from} onChange={setFrom} />
        <input
          className={styles.amount}
          value={raw}
          onChange={e => setRaw(e.target.value)}
          inputMode="decimal"
          aria-label="Amount to convert"
          placeholder="0.00"
        />
      </div>

      <div className={styles.tabs}>
        <button
          className={`${styles.tab} ${!showAll ? styles.tabActive : ''}`}
          onClick={() => setShowAll(false)}
        >
          Majors
        </button>
        <button
          className={`${styles.tab} ${showAll ? styles.tabActive : ''}`}
          onClick={() => setShowAll(true)}
        >
          All {Object.keys(CURRENCY_TABLE).length}
        </button>
      </div>

      {value <= 0 && <p className={styles.muted}>Enter an amount to price it everywhere.</p>}

      {value > 0 && (
        <div className={styles.scroller}>
          <div className={styles.tableHead}>
            <span>CURRENCY</span>
            <span>STREET</span>
            <span>AT BANK RATE</span>
            <span />
          </div>
          <ul className={styles.list}>
            {targets.map(t => (
              <li key={t.code} className={styles.row}>
                <span className={styles.code}>
                  {t.code}
                  <span className={styles.name}>{t.name}</span>
                </span>
                <span className={styles.street}>{fmtAmount(t.street, t.code)}</span>
                <span className={styles.official}>
                  {t.official !== null ? fmtAmount(t.official, t.code) : '—'}
                </span>
                <button className={styles.go} onClick={() => onTrade(from, t.code)}>
                  Trade
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

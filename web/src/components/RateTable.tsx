import { useMemo, useState } from 'react';
import type { Rate } from '../hooks/useMarket';
import { num, pct, rate as fmtRate } from '../utils/format';
import styles from './RateTable.module.css';

type Filter = 'all' | 'majors' | 'parallel';

const MAJORS = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CAD', 'AUD', 'SGD', 'SEK', 'NOK', 'DKK', 'AED', 'SAR', 'KWD', 'BHD', 'OMR', 'JOD', 'DZD'];

/**
 * The parallel-market rate card.
 *
 * Every row is the street price in dinars. Where a currency runs a genuine parallel market,
 * the premium over the official bank rate is shown alongside, because that gap is the whole
 * reason the platform does not quote bank rates.
 */
export default function RateTable({
  rates, mainCurrency, ready, onPick,
}: {
  rates: Rate[];
  mainCurrency: string;
  ready: boolean;
  onPick: (code: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>('majors');
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rates
      .filter(r => {
        if (q) return r.code.toLowerCase().includes(q) || r.name.toLowerCase().includes(q);
        if (filter === 'majors') return MAJORS.includes(r.code) || r.code === mainCurrency;
        if (filter === 'parallel') return r.parallel;
        return true;
      })
      .sort((a, b) => b.dzd - a.dzd);
  }, [rates, filter, query, mainCurrency]);

  return (
    <section className={styles.card}>
      <header className={styles.head}>
        <h2 className={styles.title}>Parallel rate card</h2>
        <span className={styles.count}>{rows.length} of {rates.length}</span>
      </header>

      <div className={styles.controls}>
        <div className={styles.tabs} role="group" aria-label="Filter the rate card">
          {(['majors', 'parallel', 'all'] as Filter[]).map(f => (
            <button
              key={f}
              className={`${styles.tab} ${filter === f && !query ? styles.tabActive : ''}`}
              onClick={() => { setFilter(f); setQuery(''); }}
              aria-pressed={filter === f && !query}
            >
              {f === 'majors' ? 'Majors' : f === 'parallel' ? 'Parallel markets' : 'All'}
            </button>
          ))}
        </div>
        <input
          className={styles.filterInput}
          placeholder="Filter"
          value={query}
          onChange={e => setQuery(e.target.value)}
          aria-label="Filter the rate card"
        />
      </div>

      <div className={styles.tableHead}>
        <span>Currency</span>
        <span>Street DA</span>
        <span>vs bank</span>
      </div>

      <ul className={styles.list}>
        {!ready && <li className={styles.loading}>Loading rates</li>}
        {ready && rows.length === 0 && <li className={styles.loading}>Nothing matches that filter.</li>}
        {rows.map(r => (
          <li key={r.code}>
            <button className={styles.row} onClick={() => onPick(r.code)} title={`Chart ${r.code}`}>
              <span className={styles.cellName}>
                <span className={styles.code}>{r.code}</span>
                <span className={styles.name}>{r.name}</span>
              </span>
              <span className={styles.cellRate}>{fmtRate(r.dzd)}</span>
              <span className={styles.cellPremium}>
                {r.premiumPct === null
                  ? <span className={styles.clean}>market</span>
                  : <span className={styles.premium}>{pct(r.premiumPct)}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>

      <p className={styles.footnote}>
        Street prices in Algerian dinars, calibrated to the Square Port-Saïd cash rate of {num(228, 0)} DA per USD.
        &ldquo;Market&rdquo; means the currency has no parallel premium: the street rate and the interbank rate agree.
      </p>
    </section>
  );
}

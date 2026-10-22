import { useState } from 'react';
import CurrencyPicker from './CurrencyPicker';
import type { Alert } from '../hooks/useAlerts';
import { dateTimeOf, rate as fmtRate } from '../utils/format';
import styles from './AlertsPanel.module.css';

/**
 * Rate alerts. These run in this tab against the live stream, so the panel says so
 * rather than implying a push that cannot arrive while the app is closed.
 */
export default function AlertsPanel({
  alerts, rateOf, onAdd, onRemove,
}: {
  alerts: Alert[];
  rateOf: (base: string, quote: string) => number;
  onAdd: (base: string, quote: string, level: number, direction: 'above' | 'below') => void;
  onRemove: (id: string) => void;
}) {
  const [base, setBase] = useState('EUR');
  const [quote, setQuote] = useState('DZD');
  const [level, setLevel] = useState('');
  const [direction, setDirection] = useState<'above' | 'below'>('above');

  const live = rateOf(base, quote);
  const parsed = Number(level.replace(/[^\d.]/g, ''));
  const valid = Number.isFinite(parsed) && parsed > 0;

  return (
    <section className={styles.card}>
      <header className={styles.head}>
        <h2 className={styles.title}>Rate alerts</h2>
        <span className={styles.count}>{alerts.filter(a => !a.firedAt).length} armed</span>
      </header>

      <div className={styles.form}>
        <div className={styles.pairRow}>
          <CurrencyPicker id="alert-base" label="Alert base" value={base} onChange={setBase} exclude={quote} />
          <span className={styles.slash}>/</span>
          <CurrencyPicker id="alert-quote" label="Alert quote" value={quote} onChange={setQuote} exclude={base} />
        </div>

        <div className={styles.levelRow}>
          <div className={styles.dirGroup} role="group" aria-label="Alert direction">
            <button
              className={`${styles.dir} ${direction === 'above' ? styles.dirActive : ''}`}
              onClick={() => setDirection('above')}
              aria-pressed={direction === 'above'}
            >
              Rises to
            </button>
            <button
              className={`${styles.dir} ${direction === 'below' ? styles.dirActive : ''}`}
              onClick={() => setDirection('below')}
              aria-pressed={direction === 'below'}
            >
              Falls to
            </button>
          </div>
          <input
            className={styles.level}
            value={level}
            onChange={e => setLevel(e.target.value)}
            placeholder={live ? fmtRate(live) : '0.00'}
            inputMode="decimal"
            aria-label="Alert level"
          />
        </div>

        <div className={styles.liveRow}>
          <span>Now</span>
          <span className={styles.liveVal}>{live ? fmtRate(live) : '—'}</span>
        </div>

        <button
          className={styles.add}
          disabled={!valid}
          onClick={() => { onAdd(base, quote, parsed, direction); setLevel(''); }}
        >
          Arm alert
        </button>
        <p className={styles.note}>
          Alerts are checked in this tab against the live stream. They do not fire while
          the app is closed.
        </p>
      </div>

      {alerts.length > 0 && (
        <ul className={styles.list}>
          {alerts.map(a => (
            <li key={a.id} className={`${styles.row} ${a.firedAt ? styles.rowFired : ''}`}>
              <span className={styles.rowPair}>{a.base}/{a.quote}</span>
              <span className={styles.rowCond}>
                {a.direction === 'above' ? '≥' : '≤'} {fmtRate(a.level)}
              </span>
              <span className={styles.rowState}>
                {a.firedAt ? `hit ${dateTimeOf(a.firedAt)}` : 'armed'}
              </span>
              <button className={styles.remove} onClick={() => onRemove(a.id)} aria-label="Remove alert">
                &times;
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

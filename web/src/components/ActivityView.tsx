import type { Quote, Trade, Wallet } from '../hooks/useMarket';
import { amount as fmtAmount, dateTimeOf, num, pct, rate as fmtRate } from '../utils/format';
import { IconMarkets } from './Icons';
import styles from './ActivityView.module.css';

/** Trade history and the weekly allowance, both read from the account's real records. */
export default function ActivityView({
  trades, quotes, wallets, totalUsd, weeklyUsed, weeklyLimit, ready, onChart,
}: {
  trades: Trade[];
  quotes: Quote[];
  wallets: Wallet[];
  totalUsd: number;
  weeklyUsed: number;
  weeklyLimit: number;
  ready: boolean;
  onChart: (base: string, quote: string) => void;
}) {
  const share = weeklyLimit > 0 ? Math.min(100, (weeklyUsed / weeklyLimit) * 100) : 0;
  const volume = trades.reduce((sum, t) => sum + t.usd_volume, 0);

  // Holdings that actually carry a balance, largest first, with their share of the book.
  const funded = wallets
    .filter(w => w.balance > 0)
    .sort((a, b) => b.usd_value - a.usd_value);
  const bookUsd = funded.reduce((sum, w) => sum + w.usd_value, 0) || totalUsd || 1;
  const biggest = funded[0];
  const lastFill = trades[0];
  const avgFill = trades.length ? volume / trades.length : 0;

  // Where the volume actually went, netted per currency across every fill.
  const flows = (() => {
    const map = new Map<string, { code: string; inUsd: number; outUsd: number; fills: number }>();
    for (const t of trades) {
      // usd_volume is the notional of the whole fill, so it applies to both legs.
      const touch = (code: string, dir: 'in' | 'out') => {
        const e = map.get(code) ?? { code, inUsd: 0, outUsd: 0, fills: 0 };
        if (dir === 'in') e.inUsd += t.usd_volume; else e.outUsd += t.usd_volume;
        e.fills += 1;
        map.set(code, e);
      };
      touch(t.to_currency, 'in');
      touch(t.from_currency, 'out');
    }
    return [...map.values()].sort((a, b) => (b.inUsd + b.outUsd) - (a.inUsd + a.outUsd));
  })();
  const flowMax = Math.max(1, ...flows.map(f => f.inUsd + f.outUsd));

  /** Download the fills as CSV, built in the browser from the records already loaded. */
  function exportCsv() {
    const head = ['executed_at', 'from_currency', 'from_amount', 'to_currency', 'to_amount', 'rate', 'usd_volume'];
    const rows = trades.map(t => [
      new Date(t.created_at).toISOString(),
      t.from_currency, String(t.from_amount),
      t.to_currency, String(t.to_amount),
      String(t.rate), String(t.usd_volume),
    ]);
    // Quote every field so a value containing a comma cannot shift the columns.
    const csv = [head, ...rows]
      .map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `zizz-trades-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className={styles.grid}>
      <div className={styles.mainCol}>
      <section className={styles.summaryCard}>
        <header className={styles.head}>
          <h2 className={styles.title}>Account summary</h2>
          <span className={styles.count}>{funded.length} funded of {wallets.length}</span>
        </header>
        <div className={styles.sumGrid}>
          <Sum label="BOOK VALUE" value={`${num(totalUsd, 2)}`} unit="USD" />
          <Sum label="FILLS" value={num(trades.length, 0)} unit={trades.length === 1 ? 'trade' : 'trades'} />
          <Sum label="LIFETIME VOLUME" value={num(volume, 2)} unit="USD" />
          <Sum label="AVERAGE FILL" value={num(avgFill, 2)} unit="USD" />
          <Sum
            label="LARGEST HOLDING"
            value={biggest ? biggest.currency : '—'}
            unit={biggest ? `${fmtAmount(biggest.balance, biggest.currency)}` : 'none yet'}
          />
          <Sum
            label="LAST FILL"
            value={lastFill ? `${lastFill.from_currency}→${lastFill.to_currency}` : '—'}
            unit={lastFill ? dateTimeOf(lastFill.created_at) : 'no trades yet'}
          />
        </div>
      </section>


      <section className={styles.card}>
        <header className={styles.head}>
          <h2 className={styles.title}>Currency flow</h2>
          <span className={styles.count}>by USD notional</span>
        </header>
        {flows.length === 0 && (
          <p className={styles.muted}>Nothing routed yet. Flow appears once you trade.</p>
        )}
        {flows.length > 0 && (
          <ul className={styles.flowList}>
            {flows.map(f => (
              <li key={f.code} className={styles.flowRow}>
                <span className={styles.flowCode}>{f.code}</span>
                <span className={styles.flowBars}>
                  <span
                    className={styles.flowOut}
                    style={{ width: `${(f.outUsd / flowMax) * 100}%` }}
                    title={`Out ${num(f.outUsd, 2)} USD`}
                  />
                  <span
                    className={styles.flowIn}
                    style={{ width: `${(f.inUsd / flowMax) * 100}%` }}
                    title={`In ${num(f.inUsd, 2)} USD`}
                  />
                </span>
                <span className={styles.flowNum}>{num(f.inUsd + f.outUsd, 2)}</span>
              </li>
            ))}
          </ul>
        )}
        {flows.length > 0 && (
          <div className={styles.flowKey}>
            <span><i className={styles.keyOut} /> sold</span>
            <span><i className={styles.keyIn} /> bought</span>
          </div>
        )}
      </section>

      <section className={styles.card}>
        <header className={styles.head}>
          <h2 className={styles.title}>Trade history</h2>
          <div className={styles.headActions}>
            <span className={styles.count}>{trades.length} {trades.length === 1 ? 'fill' : 'fills'}</span>
            {trades.length > 0 && (
              <button className={styles.export} onClick={exportCsv}>Export CSV</button>
            )}
          </div>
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

      </div>

      <div className={styles.side}>
        <section className={styles.card}>
        <header className={styles.head}>
          <h2 className={styles.title}>Holdings</h2>
          <span className={styles.count}>by USD value</span>
        </header>
        {funded.length === 0 && (
          <p className={styles.muted}>No funded wallets yet.</p>
        )}
        {funded.length > 0 && (
          <ul className={styles.allocList}>
            {funded.map(w => {
              const sharePct = (w.usd_value / bookUsd) * 100;
              return (
                <li key={w.currency} className={styles.allocRow}>
                  <div className={styles.allocTop}>
                    <span className={styles.allocCode}>{w.currency}</span>
                    <span className={styles.allocName}>{w.name}</span>
                    <span className={styles.allocVal}>{fmtAmount(w.balance, w.currency)}</span>
                    <span className={styles.allocPct}>{num(sharePct, 1)}%</span>
                  </div>
                  <div className={styles.allocTrack}>
                    <div className={styles.allocFill} style={{ width: `${Math.max(1, sharePct)}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        </section>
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

function Sum({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className={styles.sumCell}>
      <span className={styles.sumLabel}>{label}</span>
      <span className={styles.sumVal}>{value}</span>
      <span className={styles.sumUnit}>{unit}</span>
    </div>
  );
}

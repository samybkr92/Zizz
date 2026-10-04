import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import styles from './Dashboard.module.css';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';

const CURRENCIES = ['DZD', 'EUR', 'USD', 'GBP', 'CHF'] as const;
type Currency = typeof CURRENCIES[number];

const FLAG: Record<Currency, string> = {
  DZD: '🇩🇿', EUR: '🇪🇺', USD: '🇺🇸', GBP: '🇬🇧', CHF: '🇨🇭',
};
const SYMBOL: Record<Currency, string> = {
  DZD: 'DA', EUR: '€', USD: '$', GBP: '£', CHF: 'Fr',
};

interface Wallet { currency: Currency; balance: number; }
interface Quote { pair: string; base: Currency; quote: Currency; price: number; change24h: number; }
interface Trade { id: number; from_currency: string; to_currency: string; from_amount: number; to_amount: number; rate: number; created_at: number; }

function fmt(n: number, decimals = 2): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function NavBar({ onLogout, name }: { onLogout: () => void; name: string }) {
  return (
    <nav className={styles.nav}>
      <div className={styles.navBrand}>
        <svg width="28" height="28" viewBox="0 0 64 64" fill="none">
          <defs>
            <linearGradient id="dlg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#7C3AED" />
              <stop offset="100%" stopColor="#06B6D4" />
            </linearGradient>
          </defs>
          <rect width="64" height="64" rx="16" fill="#0F0F1A" />
          <path d="M14 16h28l-20 14h24M18 34l20-14" stroke="url(#dlg)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M18 48h28L26 34h22" stroke="url(#dlg)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>Zizz</span>
      </div>
      <div className={styles.navUser}>
        <span className={styles.avatar}>{name.charAt(0).toUpperCase()}</span>
        <span className="text-muted" style={{ fontSize: 14 }}>{name}</span>
        <button className="btn btn-ghost btn-sm" onClick={onLogout}>Sign out</button>
      </div>
    </nav>
  );
}

function WalletCard({ wallet }: { wallet: Wallet }) {
  return (
    <div className={`card ${styles.walletCard}`}>
      <div className={styles.walletFlag}>{FLAG[wallet.currency]}</div>
      <div className={styles.walletCurrency}>{wallet.currency}</div>
      <div className={styles.walletBalance}>
        <span className={styles.walletSymbol}>{SYMBOL[wallet.currency]}</span>
        <span className="mono">{fmt(wallet.balance, wallet.currency === 'DZD' ? 0 : 2)}</span>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { user, token, logout } = useAuth();
  const navigate = useNavigate();
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [weeklyUsed, setWeeklyUsed] = useState(0);

  // Trade form
  const [fromCur, setFromCur] = useState<Currency>('DZD');
  const [toCur, setToCur] = useState<Currency>('EUR');
  const [amount, setAmount] = useState('');
  const [preview, setPreview] = useState<{ toAmount: number; rate: number } | null>(null);
  const [tradeError, setTradeError] = useState('');
  const [tradeLoading, setTradeLoading] = useState(false);

  const headers = { Authorization: `Bearer ${token}`, 'content-type': 'application/json' };

  const fetchData = useCallback(async () => {
    try {
      const [walletRes, quoteRes, tradeRes] = await Promise.all([
        fetch(`${API}/api/wallets`, { headers }),
        fetch(`${API}/api/quotes`),
        fetch(`${API}/api/trades?limit=10`, { headers }),
      ]);
      if (!walletRes.ok || !tradeRes.ok) { logout(); navigate('/login'); return; }
      const w = await walletRes.json();
      const q = await quoteRes.json();
      const t = await tradeRes.json();
      setWallets(w.wallets ?? []);
      setQuotes(q.quotes ?? []);
      setTrades(t.trades ?? []);
      setWeeklyUsed(t.weeklyUsed ?? 0);
    } catch {
      /* ignore */
    }
  }, [token]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Live quotes via SSE
  useEffect(() => {
    const es = new EventSource(`${API}/api/prices/stream`);
    es.addEventListener('tick', () => {
      fetch(`${API}/api/quotes`).then(r => r.json()).then(d => setQuotes(d.quotes ?? []));
    });
    return () => es.close();
  }, []);

  // Preview
  useEffect(() => {
    if (!amount || fromCur === toCur) { setPreview(null); return; }
    const q = quotes.find(q => (q.base === fromCur && q.quote === toCur) || (q.base === toCur && q.quote === fromCur));
    if (!q) { setPreview(null); return; }
    let rate = q.price;
    if (q.base === toCur) rate = 1 / rate;
    const toAmount = Number(amount) * rate * 0.9985; // spread
    setPreview({ toAmount, rate });
  }, [amount, fromCur, toCur, quotes]);

  async function executeTrade() {
    if (!amount || !preview) return;
    setTradeError('');
    setTradeLoading(true);
    try {
      const r = await fetch(`${API}/api/trades`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ fromCurrency: fromCur, toCurrency: toCur, fromAmount: Number(amount) }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.message ?? 'Trade failed');
      setAmount('');
      setPreview(null);
      await fetchData();
    } catch (err) {
      setTradeError(err instanceof Error ? err.message : 'Trade failed');
    } finally {
      setTradeLoading(false);
    }
  }

  const fromWallet = wallets.find(w => w.currency === fromCur);

  function handleLogout() { logout(); navigate('/'); }

  return (
    <div className={styles.page}>
      <NavBar onLogout={handleLogout} name={user?.name ?? 'Trader'} />

      <main className={styles.main}>
        <div className={styles.container}>

          {/* ── Wallets ── */}
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}>My Wallets</h2>
            <div className={styles.walletGrid}>
              {wallets.map(w => <WalletCard key={w.currency} wallet={w} />)}
            </div>
          </section>

          <div className={styles.twoCol}>
            {/* ── Trade Panel ── */}
            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>Quick Trade</h2>
              <div className="card">
                <div className={styles.tradeRow}>
                  <div className={styles.tradeField}>
                    <label>From</label>
                    <select className="input" value={fromCur} onChange={e => setFromCur(e.target.value as Currency)}>
                      {CURRENCIES.map(c => <option key={c} value={c}>{FLAG[c]} {c}</option>)}
                    </select>
                  </div>
                  <button className={styles.swapBtn} onClick={() => { setFromCur(toCur); setToCur(fromCur); }} title="Swap">⇄</button>
                  <div className={styles.tradeField}>
                    <label>To</label>
                    <select className="input" value={toCur} onChange={e => setToCur(e.target.value as Currency)}>
                      {CURRENCIES.filter(c => c !== fromCur).map(c => <option key={c} value={c}>{FLAG[c]} {c}</option>)}
                    </select>
                  </div>
                </div>

                <div className={styles.tradeField} style={{ marginTop: 16 }}>
                  <label>Amount ({fromCur})</label>
                  <input
                    className="input"
                    type="number"
                    min="0"
                    step="any"
                    placeholder={`Max ${fromWallet ? fmt(fromWallet.balance, 0) : '0'}`}
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                  />
                  {fromWallet && (
                    <button
                      className={styles.maxBtn}
                      onClick={() => setAmount(String(Math.floor(fromWallet.balance)))}
                    >
                      MAX
                    </button>
                  )}
                </div>

                {preview && (
                  <div className={styles.preview}>
                    <div className={styles.previewRow}>
                      <span className="text-muted">You receive</span>
                      <span className="mono gradient-text" style={{ fontSize: 20, fontWeight: 700 }}>
                        {SYMBOL[toCur]} {fmt(preview.toAmount)}
                      </span>
                    </div>
                    <div className={styles.previewRow}>
                      <span className="text-muted">Rate</span>
                      <span className="mono">1 {fromCur} = {fmt(preview.rate, 4)} {toCur}</span>
                    </div>
                    <div className={styles.previewRow}>
                      <span className="text-muted">Spread</span>
                      <span className="text-muted">0.15%</span>
                    </div>
                  </div>
                )}

                {tradeError && <p className={styles.tradeError}>{tradeError}</p>}

                <div className={styles.weeklyBar}>
                  <div className={styles.weeklyLabel}>
                    <span className="text-muted" style={{ fontSize: 13 }}>Weekly limit</span>
                    <span className="mono" style={{ fontSize: 13 }}>${fmt(weeklyUsed)} / $1,000</span>
                  </div>
                  <div className={styles.weeklyTrack}>
                    <div className={styles.weeklyFill} style={{ width: `${Math.min(weeklyUsed / 10, 100)}%` }} />
                  </div>
                </div>

                <button
                  className="btn btn-primary w-full"
                  style={{ marginTop: 16 }}
                  onClick={executeTrade}
                  disabled={!preview || tradeLoading}
                >
                  {tradeLoading ? 'Executing…' : `Exchange ${fromCur} → ${toCur}`}
                </button>
              </div>
            </section>

            {/* ── Live Quotes ── */}
            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>Live Rates</h2>
              <div className="card" style={{ padding: 0 }}>
                {quotes.map(q => (
                  <div key={q.pair} className={styles.quoteRow}>
                    <div>
                      <div style={{ fontWeight: 600 }}>{q.pair}</div>
                      <div className={`mono ${styles.quotePrice}`}>{fmt(q.price, q.price > 10 ? 2 : 4)}</div>
                    </div>
                    <span className={`badge ${q.change24h >= 0 ? 'badge-green' : 'badge-red'}`}>
                      {q.change24h >= 0 ? '▲' : '▼'} {Math.abs(q.change24h).toFixed(2)}%
                    </span>
                  </div>
                ))}
                {quotes.length === 0 && (
                  <p className="text-muted" style={{ padding: 24, textAlign: 'center' }}>Loading rates…</p>
                )}
              </div>
            </section>
          </div>

          {/* ── Trade History ── */}
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}>Recent Trades</h2>
            <div className="card" style={{ overflowX: 'auto' }}>
              {trades.length === 0 ? (
                <p className="text-muted" style={{ textAlign: 'center', padding: '32px 0' }}>
                  No trades yet. Make your first exchange above!
                </p>
              ) : (
                <table className={styles.tradeTable}>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>From</th>
                      <th>To</th>
                      <th>Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trades.map(t => (
                      <tr key={t.id}>
                        <td className="text-muted" style={{ fontSize: 13 }}>
                          {new Date(t.created_at).toLocaleDateString()}
                        </td>
                        <td>
                          <span className="text-red">−</span>{' '}
                          <strong>{fmt(t.from_amount)}</strong>{' '}
                          <span className="text-muted">{t.from_currency}</span>
                        </td>
                        <td>
                          <span className="text-green">+</span>{' '}
                          <strong>{fmt(t.to_amount)}</strong>{' '}
                          <span className="text-muted">{t.to_currency}</span>
                        </td>
                        <td className="mono text-muted" style={{ fontSize: 13 }}>
                          {fmt(t.rate, 4)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>

        </div>
      </main>
    </div>
  );
}

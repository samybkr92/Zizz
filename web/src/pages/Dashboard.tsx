import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import styles from './Dashboard.module.css';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, BarChart, Bar, CartesianGrid } from 'recharts';
import { Search, Bell, Menu, User as UserIcon } from 'lucide-react';

const API = import.meta.env.VITE_API_URL ?? '';

const CURRENCIES = ['DZD', 'EUR', 'USD', 'GBP', 'CHF'] as const;
type Currency = typeof CURRENCIES[number];

const FLAG: Record<Currency, string> = { DZD: '🇩🇿', EUR: '🇪🇺', USD: '🇺🇸', GBP: '🇬🇧', CHF: '🇨🇭' };
const SYMBOL: Record<Currency, string> = { DZD: 'DA', EUR: '€', USD: '$', GBP: '£', CHF: 'Fr' };

interface Wallet { currency: Currency; balance: number; }
interface Quote { pair: string; base: Currency; quote: Currency; price: number; change24h: number; }
interface Trade { id: number; from_currency: string; to_currency: string; from_amount: number; to_amount: number; rate: number; created_at: number; }

function fmt(n: number, d = 2) {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
}

// Mock chart data for main chart
const chartData = Array.from({ length: 30 }, (_, i) => ({
  time: `Day ${i + 1}`,
  price: 40000 + Math.random() * 15000 + (i * 500)
}));

const longsVsShorts = [
  { name: 'BTC', longs: 65, shorts: 35 },
  { name: 'ETH', longs: 55, shorts: 45 },
  { name: 'SOL', longs: 70, shorts: 30 },
  { name: 'XRP', longs: 48, shorts: 52 },
];

function NavBar({ onLogout, name }: { onLogout: () => void; name: string }) {
  return (
    <nav className={styles.nav}>
      <div className={styles.navBrand}>
        <div style={{ width: 28, height: 28, background: 'var(--primary)', borderRadius: '6px' }} />
        ZIZZ
      </div>
      
      <div className={styles.searchBar}>
        <Search size={16} color="var(--text-muted)" />
        <input type="text" placeholder="Search any token..." />
      </div>

      <div className={styles.navUser}>
        <button className="btn btn-ghost btn-sm" style={{ padding: '8px 12px', border: 'none' }}>
          <Bell size={18} />
        </button>
        <div className={styles.avatar}>
          <UserIcon size={16} />
        </div>
        <button className="btn btn-ghost btn-sm" onClick={onLogout} style={{ border: 'none' }}>Logout</button>
      </div>
    </nav>
  );
}

export default function Dashboard() {
  const { user, token, logout } = useAuth();
  const navigate = useNavigate();

  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);

  const fetchData = useCallback(async () => {
    if (!token) return;
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [rW, rQ, rT] = await Promise.all([
        fetch(`${API}/api/wallets`, { headers }),
        fetch(`${API}/api/quotes`),
        fetch(`${API}/api/trades`, { headers })
      ]);
      if (rW.ok) setWallets((await rW.json()).wallets);
      if (rQ.ok) setQuotes((await rQ.json()).quotes);
      if (rT.ok) setTrades((await rT.json()).trades);
    } catch (err) {
      console.error(err);
    }
  }, [token]);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 5000);
    return () => clearInterval(interval);
  }, [fetchData]);

  function handleLogout() { logout(); navigate('/'); }

  return (
    <div className={styles.page}>
      <NavBar onLogout={handleLogout} name={user?.name ?? 'Trader'} />

      <main className={styles.main}>
        <div className={styles.container}>
          
          <div className={styles.dashboardGrid}>
            
            {/* ── Left Column: Longs vs Shorts ── */}
            <div className={styles.colLeft}>
              <div className="card" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                <h3 style={{ fontSize: 16, marginBottom: 20 }}>Longs vs Shorts</h3>
                <div style={{ flex: 1, minHeight: 250 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={longsVsShorts} layout="vertical" margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
                      <XAxis type="number" hide />
                      <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
                      <Tooltip cursor={{ fill: 'rgba(255,255,255,0.05)' }} contentStyle={{ background: '#111', border: '1px solid #333' }} />
                      <Bar dataKey="longs" stackId="a" fill="var(--primary)" radius={[4, 0, 0, 4]} />
                      <Bar dataKey="shorts" stackId="a" fill="var(--red)" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                
                <div style={{ marginTop: 24 }}>
                  <h3 style={{ fontSize: 16, marginBottom: 16 }}>My Balances</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {wallets.length === 0 && <p className="text-muted">Loading wallets...</p>}
                    {wallets.map(w => (
                      <div key={w.currency} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          <span style={{ fontSize: 20 }}>{FLAG[w.currency]}</span>
                          <span style={{ fontWeight: 600 }}>{w.currency}</span>
                        </div>
                        <span className="mono">{SYMBOL[w.currency]} {fmt(w.balance)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* ── Center Column: Main Chart ── */}
            <div className={styles.colCenter}>
              <div className="card" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
                  <div>
                    <h2 style={{ fontSize: 28, marginBottom: 4 }}>Cryptocurrencies</h2>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                      <span className="mono" style={{ fontSize: 32, fontWeight: 700 }}>$65,432.00</span>
                      <span className="badge badge-green">+2.4%</span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn btn-ghost btn-sm" style={{ borderColor: 'var(--primary)', color: 'var(--primary)' }}>24h</button>
                    <button className="btn btn-ghost btn-sm">7d</button>
                    <button className="btn btn-ghost btn-sm">1M</button>
                  </div>
                </div>
                
                <div style={{ flex: 1, minHeight: 300 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <defs>
                        <linearGradient id="colorPrice" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.4}/>
                          <stop offset="95%" stopColor="var(--primary)" stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                      <XAxis dataKey="time" hide />
                      <YAxis domain={['dataMin - 1000', 'dataMax + 1000']} hide />
                      <Tooltip contentStyle={{ background: '#111', border: '1px solid #333' }} />
                      <Area type="monotone" dataKey="price" stroke="var(--primary)" strokeWidth={3} fillOpacity={1} fill="url(#colorPrice)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* ── Right Column: Market Assets ── */}
            <div className={styles.colRight}>
              <div className="card" style={{ height: '100%', overflowY: 'auto' }}>
                <h3 style={{ fontSize: 16, marginBottom: 20 }}>Live Markets</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {quotes.map(q => (
                    <div key={q.pair} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 16, borderBottom: '1px solid var(--border-light)' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 15 }}>{q.pair}</div>
                        <div className="mono text-muted" style={{ fontSize: 13 }}>Vol: 1.2M</div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div className="mono" style={{ fontWeight: 600 }}>{fmt(q.price, q.price > 10 ? 2 : 4)}</div>
                        <div style={{ color: q.change24h >= 0 ? 'var(--green)' : 'var(--red)', fontSize: 13, fontWeight: 500 }}>
                          {q.change24h >= 0 ? '+' : ''}{q.change24h.toFixed(2)}%
                        </div>
                      </div>
                    </div>
                  ))}
                  {quotes.length === 0 && <p className="text-muted">Loading markets...</p>}
                </div>
              </div>
            </div>

          </div>

        </div>
      </main>
    </div>
  );
}

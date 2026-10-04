import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import styles from './LandingPage.module.css';

/* ── Animated ticker data (static demo values) ── */
const PAIRS = [
  { pair: 'EUR/USD', price: 1.1625, change: +0.23 },
  { pair: 'GBP/USD', price: 1.3410, change: -0.11 },
  { pair: 'USD/DZD', price: 134.85, change: +0.45 },
  { pair: 'EUR/DZD', price: 156.70, change: +0.68 },
  { pair: 'GBP/DZD', price: 180.50, change: -0.09 },
  { pair: 'USD/CHF', price: 0.8892, change: +0.14 },
];

const FEATURES = [
  {
    icon: '⚡',
    title: 'Lightning Fast',
    desc: 'Trades execute in milliseconds with live market rates refreshed every 2 seconds.',
  },
  {
    icon: '🔒',
    title: 'Bank-Grade Security',
    desc: 'JWT auth, scrypt password hashing, and end-to-end encryption keep your funds safe.',
  },
  {
    icon: '📊',
    title: 'Live FX Charts',
    desc: 'Full OHLC candlestick charts across 1m, 1h and 1d timeframes for every pair.',
  },
  {
    icon: '🌍',
    title: 'Multi-Currency',
    desc: 'Trade DZD, EUR, USD, GBP and CHF — with more currencies coming soon.',
  },
  {
    icon: '💳',
    title: 'Virtual Wallets',
    desc: 'Separate wallets per currency. Track balances and history in one place.',
  },
  {
    icon: '📈',
    title: 'Smart Limits',
    desc: 'Weekly exchange allowances help you manage risk and stay within budget.',
  },
];

const STEPS = [
  { n: '01', title: 'Create Account', desc: 'Sign up in 30 seconds — no KYC, no waiting.' },
  { n: '02', title: 'Fund Your Wallet', desc: 'Start with 100,000 DA virtual balance, ready to trade.' },
  { n: '03', title: 'Trade Instantly', desc: 'Pick a pair, enter an amount, and execute at live rates.' },
];

/* ── Ticker component ── */
function Ticker() {
  const [offset, setOffset] = useState(0);
  const rafRef = useRef<number>(0);
  const startRef = useRef<number | null>(null);

  useEffect(() => {
    function animate(ts: number) {
      if (!startRef.current) startRef.current = ts;
      const elapsed = ts - startRef.current;
      setOffset((elapsed * 0.03) % 100);
      rafRef.current = requestAnimationFrame(animate);
    }
    rafRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafRef.current);
  }, []);

  const items = [...PAIRS, ...PAIRS]; // doubled for seamless loop

  return (
    <div className={styles.ticker}>
      <div className={styles.tickerTrack} style={{ transform: `translateX(-${offset}%)` }}>
        {items.map((p, i) => (
          <span key={i} className={styles.tickerItem}>
            <span className={styles.tickerPair}>{p.pair}</span>
            <span className={styles.tickerPrice}>{p.price.toFixed(p.price > 10 ? 2 : 4)}</span>
            <span className={p.change >= 0 ? styles.tickerUp : styles.tickerDown}>
              {p.change >= 0 ? '▲' : '▼'} {Math.abs(p.change).toFixed(2)}%
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}
/* ── Hero mini-chart (SVG sparkline) ── */
function MiniChart() {
  const points = [52, 58, 54, 62, 60, 68, 64, 72, 70, 76, 73, 80, 78, 84, 82, 88];
  const w = 320;
  const h = 100;
  const xs = points.map((_, i) => (i / (points.length - 1)) * w);
  const ys = points.map(v => h - ((v - 50) / 40) * h);
  const path = xs.map((x, i) => `${i === 0 ? 'M' : 'L'} ${x} ${ys[i]}`).join(' ');
  const area = `${path} L ${w} ${h} L 0 ${h} Z`;

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className={styles.miniChart}>
      <defs>
        <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#chartGrad)" />
      <path d={path} fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
      <circle cx={xs[xs.length - 1]} cy={ys[ys.length - 1]} r="4" fill="#ffffff" />
    </svg>
  );
}

/* ── Main component ── */
export default function LandingPage() {
  const [mobileMenu, setMobileMenu] = useState(false);

  return (
    <div className={styles.page}>

      {/* ── Navbar ── */}
      <nav className={styles.nav}>
        <div className={`container ${styles.navInner}`}>
          <Link to="/" className={styles.logo}>
            <div className={styles.logoMark}>Z</div>
            <span>Zizz</span>
          </Link>

          <div className={styles.navLinks}>
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#rates">Live Rates</a>
          </div>

          <div className={styles.navCta}>
            <Link to="/login" className="btn btn-ghost btn-sm">Sign In</Link>
            <Link to="/register" className="btn btn-primary btn-sm">Get Started</Link>
          </div>

          <button className={styles.hamburger} onClick={() => setMobileMenu(v => !v)} aria-label="Menu">
            <span /><span /><span />
          </button>
        </div>

        {mobileMenu && (
          <div className={styles.mobileMenu}>
            <a href="#features" onClick={() => setMobileMenu(false)}>Features</a>
            <a href="#how" onClick={() => setMobileMenu(false)}>How it works</a>
            <a href="#rates" onClick={() => setMobileMenu(false)}>Live Rates</a>
            <Link to="/login" onClick={() => setMobileMenu(false)}>Sign In</Link>
            <Link to="/register" className="btn btn-primary" onClick={() => setMobileMenu(false)}>Get Started</Link>
          </div>
        )}
      </nav>

      {/* ── Ticker bar ── */}
      <Ticker />

      {/* ── Hero ── */}
      <section className={styles.hero}>
        <div className="container">
          <div className={styles.heroContent}>
            <div className={`badge badge-gray  ${styles.heroBadge}`}>
              ⚡ Live FX Trading Platform
            </div>

            <h1 className={` ${styles.heroTitle}`}>
              Exchange Currency at{' '}
              <span className="">Lightning Speed</span>
            </h1>

            <p className={` ${styles.heroSub}`}>
              Trade DZD, EUR, USD, GBP and CHF with real-time rates, instant execution,
              and full portfolio visibility — all in one beautiful platform.
            </p>

            <div className={` ${styles.heroCtas}`}>
              <Link to="/register" className="btn btn-primary">
                Start Trading Free →
              </Link>
              <Link to="/login" className="btn btn-ghost">
                Sign In
              </Link>
            </div>

            <div className={` ${styles.heroStats}`}>
              {[
                { label: 'Currencies', value: '5' },
                { label: 'Pairs', value: '7+' },
                { label: 'Refresh Rate', value: '2s' },
              ].map(s => (
                <div key={s.label} className={styles.heroStat}>
                  <span className={` ${styles.heroStatVal}`}>{s.value}</span>
                  <span className="text-muted">{s.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Hero Card */}
          <div className={`  ${styles.heroCard}`}>
            <div className="card">
              <div className={styles.heroCardHeader}>
                <span className="badge badge-gray">EUR / DZD</span>
                <span className="badge badge-green">● LIVE</span>
              </div>
              <div className={styles.heroCardPrice}>
                <span className="mono ">156.70</span>
                <span className="badge badge-green">▲ 0.68%</span>
              </div>
              <MiniChart />
              <div className={styles.heroCardFooter}>
                <div>
                  <p className="text-muted" style={{ fontSize: 12 }}>24h High</p>
                  <p className="mono" style={{ fontWeight: 600 }}>157.42</p>
                </div>
                <div>
                  <p className="text-muted" style={{ fontSize: 12 }}>24h Low</p>
                  <p className="mono" style={{ fontWeight: 600 }}>155.88</p>
                </div>
                <div>
                  <p className="text-muted" style={{ fontSize: 12 }}>Volume</p>
                  <p className="mono" style={{ fontWeight: 600 }}>84.2k</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Features ── */}
      <section className={styles.section} id="features">
        <div className="container">
          <div className={`text-center ${styles.sectionHead}`}>
            <div className="badge badge-gray" style={{ margin: '0 auto 16px' }}>Features</div>
            <h2>Everything you need to <span className="">trade smarter</span></h2>
            <p className="text-muted" style={{ maxWidth: 520, margin: '16px auto 0' }}>
              Zizz combines real-time data, secure infrastructure, and an intuitive interface
              so you can focus on what matters — making the right trades.
            </p>
          </div>

          <div className={styles.featureGrid}>
            {FEATURES.map((f, i) => (
              <div key={f.title} className="card">
                <div className={styles.featureIcon}>{f.icon}</div>
                <h3 style={{ marginBottom: 8 }}>{f.title}</h3>
                <p className="text-muted">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── How it works ── */}
      <section className={styles.section} id="how" style={{ background: 'var(--bg-card)' }}>
        <div className="container">
          <div className={`text-center ${styles.sectionHead}`}>
            <div className="badge badge-gray" style={{ margin: '0 auto 16px' }}>Simple Process</div>
            <h2>Get trading in <span className="">3 easy steps</span></h2>
          </div>

          <div className={styles.stepsGrid}>
            {STEPS.map((s, i) => (
              <div key={s.n} className={styles.step}>
                <div className={styles.stepNum}>{s.n}</div>
                {i < STEPS.length - 1 && <div className={styles.stepLine} />}
                <h3 style={{ marginBottom: 8 }}>{s.title}</h3>
                <p className="text-muted">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Live Rates Table ── */}
      <section className={styles.section} id="rates">
        <div className="container">
          <div className={`text-center ${styles.sectionHead}`}>
            <div className="badge badge-green" style={{ margin: '0 auto 16px' }}>● Live</div>
            <h2>Live <span className="">Market Rates</span></h2>
            <p className="text-muted" style={{ maxWidth: 420, margin: '16px auto 0' }}>
              Rates update every 2 seconds. Sign in to start trading.
            </p>
          </div>

          <div className="card" style={{ overflowX: 'auto' }}>
            <table className={styles.ratesTable}>
              <thead>
                <tr>
                  <th>Pair</th>
                  <th>Price</th>
                  <th>24h Change</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {PAIRS.map(p => (
                  <tr key={p.pair}>
                    <td><strong>{p.pair}</strong></td>
                    <td className="mono">{p.price.toFixed(p.price > 10 ? 2 : 4)}</td>
                    <td className={p.change >= 0 ? 'text-green' : 'text-red'}>
                      {p.change >= 0 ? '▲' : '▼'} {Math.abs(p.change).toFixed(2)}%
                    </td>
                    <td>
                      <Link to="/register" className="btn btn-primary btn-sm">Trade</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ── CTA Banner ── */}
      <section className={styles.ctaBanner}>
        <div className="container">
          <div className={styles.ctaInner}>
            <h2>Ready to start trading?</h2>
            <p className="text-muted">Join thousands of traders already using Zizz.</p>
            <Link to="/register" className="btn btn-primary" style={{ marginTop: 24 }}>
              Create Free Account →
            </Link>
          </div>
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className={styles.footer}>
        <div className="container">
          <div className={styles.footerInner}>
            <div className={styles.footerBrand}>
              <div className={styles.logoMark}>Z</div>
              <span style={{ fontWeight: 700 }}>Zizz</span>
            </div>
            <p className="text-dim" style={{ fontSize: 13 }}>
              © {new Date().getFullYear()} Zizz. Demo trading platform — virtual funds only.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}

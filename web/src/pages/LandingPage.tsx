import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import styles from './LandingPage.module.css';

const PAIRS = [
  { pair: 'EUR/USD', price: 1.1625, change: +0.23 },
  { pair: 'GBP/USD', price: 1.3410, change: -0.11 },
  { pair: 'USD/DZD', price: 134.85, change: +0.45 },
  { pair: 'EUR/DZD', price: 156.70, change: +0.68 },
  { pair: 'GBP/DZD', price: 180.50, change: -0.09 },
  { pair: 'USD/CHF', price: 0.8892, change: +0.14 },
];

const FEATURES = [
  { n: '01', title: 'Live Rates', desc: 'OHLC candlestick charts across 1m, 1h and 1d timeframes. Rates refresh every 2 seconds.' },
  { n: '02', title: 'Instant Execution', desc: 'Trades process in milliseconds. No slippage. No delays. Every order fills at the quoted price.' },
  { n: '03', title: 'Multi-Currency', desc: 'Five currencies. Seven pairs. DZD, EUR, USD, GBP and CHF — all in one unified platform.' },
  { n: '04', title: 'Secure by Default', desc: 'JWT authentication, scrypt password hashing, and encrypted storage protect every account.' },
  { n: '05', title: 'Virtual Wallets', desc: 'Separate balance per currency. Full transaction history. Real-time portfolio view.' },
  { n: '06', title: 'Smart Limits', desc: 'Weekly exchange allowances and risk controls built directly into the execution engine.' },
];

/* ── Ticker ── */
function Ticker() {
  const items = [...PAIRS, ...PAIRS, ...PAIRS];
  return (
    <div className={styles.ticker}>
      <div className={styles.tickerTrack}>
        {items.map((p, i) => (
          <span key={i} className={styles.tickerItem}>
            <span className={styles.tickerPair}>{p.pair}</span>
            <span className={styles.tickerPrice}>{p.price.toFixed(p.price > 10 ? 2 : 4)}</span>
            <span className={p.change >= 0 ? styles.tickerUp : styles.tickerDown}>
              {p.change >= 0 ? '+' : ''}{p.change.toFixed(2)}%
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ── Animated sparkline ── */
function Sparkline() {
  const pts = [40, 47, 44, 52, 48, 57, 53, 63, 59, 68, 65, 72, 70, 78, 75, 82];
  const W = 300, H = 80;
  const xs = pts.map((_, i) => (i / (pts.length - 1)) * W);
  const min = Math.min(...pts), max = Math.max(...pts);
  const ys = pts.map(v => H - ((v - min) / (max - min)) * H);
  const d = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${ys[i].toFixed(1)}`).join(' ');
  const area = `${d} L${W} ${H} L0 ${H} Z`;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className={styles.sparkline}>
      <defs>
        <linearGradient id="sg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#sg)" />
      <path d={d} fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={xs[xs.length-1]} cy={ys[ys.length-1]} r="3.5" fill="#fff" />
    </svg>
  );
}

/* ── Live rate counter animation ── */
function Counter({ to, suffix = '' }: { to: number; suffix?: string }) {
  const [val, setVal] = useState(0);
  const ref = useRef<number>(0);
  useEffect(() => {
    const start = performance.now();
    const dur = 1400;
    function frame(ts: number) {
      const p = Math.min((ts - start) / dur, 1);
      const ease = 1 - Math.pow(1 - p, 3);
      setVal(Math.round(ease * to));
      if (p < 1) ref.current = requestAnimationFrame(frame);
    }
    ref.current = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(ref.current);
  }, [to]);
  return <>{val}{suffix}</>;
}

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className={styles.page}>

      {/* ── Nav ── */}
      <nav className={styles.nav}>
        <div className={styles.navInner}>
          <Link to="/" className={styles.logo}>
            <span className={styles.logoZ}>Z</span>
            <span>ZIZZ</span>
          </Link>

          <div className={styles.navLinks}>
            <a href="#features">Features</a>
            <a href="#how">Process</a>
            <a href="#rates">Markets</a>
          </div>

          <div className={styles.navActions}>
            <Link to="/login" className={styles.navSignIn}>Sign in</Link>
            <Link to="/register" className={styles.navCta}>Get started</Link>
          </div>

          <button className={styles.burger} onClick={() => setMenuOpen(v => !v)} aria-label="Menu">
            <span className={menuOpen ? styles.burgerOpen : ''} />
            <span className={menuOpen ? styles.burgerOpen : ''} />
          </button>
        </div>

        {menuOpen && (
          <div className={styles.mobileNav}>
            <a href="#features" onClick={() => setMenuOpen(false)}>Features</a>
            <a href="#how" onClick={() => setMenuOpen(false)}>Process</a>
            <a href="#rates" onClick={() => setMenuOpen(false)}>Markets</a>
            <Link to="/login" onClick={() => setMenuOpen(false)}>Sign in</Link>
            <Link to="/register" className={styles.navCta} onClick={() => setMenuOpen(false)}>Get started</Link>
          </div>
        )}
      </nav>

      {/* ── Ticker ── */}
      <Ticker />

      {/* ── Hero ── */}
      <section className={styles.hero}>
        <div className={styles.heroInner}>

          {/* Left */}
          <div className={styles.heroLeft}>
            <p className={styles.heroPre}>CURRENCY EXCHANGE PLATFORM</p>
            <h1 className={styles.heroH1}>
              Trade at the<br />
              <em>speed of now.</em>
            </h1>
            <p className={styles.heroDesc}>
              Real-time FX rates. Instant execution. Five currencies,
              seven pairs — all in one clean interface.
            </p>
            <div className={styles.heroBtns}>
              <Link to="/register" className={styles.btnPrimary}>Start trading free</Link>
              <Link to="/login" className={styles.btnGhost}>Sign in →</Link>
            </div>
            <div className={styles.heroMetrics}>
              <div className={styles.heroMetric}>
                <span className={styles.heroMetricVal}><Counter to={5} />+</span>
                <span className={styles.heroMetricLabel}>Currencies</span>
              </div>
              <div className={styles.heroMetricDivider} />
              <div className={styles.heroMetric}>
                <span className={styles.heroMetricVal}><Counter to={7} />+</span>
                <span className={styles.heroMetricLabel}>Pairs</span>
              </div>
              <div className={styles.heroMetricDivider} />
              <div className={styles.heroMetric}>
                <span className={styles.heroMetricVal}><Counter to={2} />s</span>
                <span className={styles.heroMetricLabel}>Refresh</span>
              </div>
            </div>
          </div>

          {/* Right — floating card */}
          <div className={styles.heroRight}>
            <div className={styles.floatCard}>
              <div className={styles.fcTop}>
                <div>
                  <p className={styles.fcLabel}>EUR / DZD</p>
                  <p className={styles.fcPrice}>156.70</p>
                </div>
                <span className={styles.fcBadge}>LIVE</span>
              </div>
              <Sparkline />
              <div className={styles.fcStats}>
                <div>
                  <p className={styles.fcStatLabel}>24H HIGH</p>
                  <p className={styles.fcStatVal}>157.42</p>
                </div>
                <div>
                  <p className={styles.fcStatLabel}>24H LOW</p>
                  <p className={styles.fcStatVal}>155.88</p>
                </div>
                <div>
                  <p className={styles.fcStatLabel}>CHANGE</p>
                  <p className={styles.fcStatVal + ' ' + styles.fcUp}>+0.68%</p>
                </div>
              </div>
              <Link to="/register" className={styles.fcBtn}>Trade now</Link>
            </div>

            {/* Decorative mini cards */}
            <div className={styles.miniCard1}>
              <span className={styles.mcLabel}>USD/DZD</span>
              <span className={styles.mcVal}>134.85</span>
              <span className={styles.mcUp}>+0.45%</span>
            </div>
            <div className={styles.miniCard2}>
              <span className={styles.mcLabel}>GBP/USD</span>
              <span className={styles.mcVal}>1.3410</span>
              <span className={styles.mcDown}>−0.11%</span>
            </div>
          </div>

        </div>
      </section>

      {/* ── Features ── */}
      <section className={styles.features} id="features">
        <div className={styles.container}>
          <div className={styles.sectionHeader}>
            <p className={styles.sectionPre}>FEATURES</p>
            <h2 className={styles.sectionH2}>Built for serious traders.</h2>
          </div>
          <div className={styles.featGrid}>
            {FEATURES.map(f => (
              <div key={f.n} className={styles.featCard}>
                <span className={styles.featNum}>{f.n}</span>
                <h3 className={styles.featTitle}>{f.title}</h3>
                <p className={styles.featDesc}>{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Process ── */}
      <section className={styles.process} id="how">
        <div className={styles.container}>
          <div className={styles.sectionHeader}>
            <p className={styles.sectionPre}>HOW IT WORKS</p>
            <h2 className={styles.sectionH2}>Three steps. Zero friction.</h2>
          </div>
          <div className={styles.processGrid}>
            {[
              { n: '01', t: 'Create Account', d: 'Sign up in under 30 seconds. No KYC. No waiting.' },
              { n: '02', t: 'Fund Wallet',     d: 'You start with 100,000 DA in virtual balance, ready to use.' },
              { n: '03', t: 'Trade',           d: 'Pick a pair, enter an amount, and execute at live market rates.' },
            ].map((s, i, arr) => (
              <div key={s.n} className={styles.processStep}>
                <div className={styles.processLeft}>
                  <span className={styles.processNum}>{s.n}</span>
                  {i < arr.length - 1 && <div className={styles.processLine} />}
                </div>
                <div className={styles.processBody}>
                  <h3 className={styles.processTitle}>{s.t}</h3>
                  <p className={styles.processDesc}>{s.d}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Markets ── */}
      <section className={styles.markets} id="rates">
        <div className={styles.container}>
          <div className={styles.sectionHeader}>
            <p className={styles.sectionPre}>MARKETS</p>
            <h2 className={styles.sectionH2}>Live market rates.</h2>
          </div>
          <div className={styles.marketsTable}>
            <div className={styles.tableHead}>
              <span>PAIR</span>
              <span>PRICE</span>
              <span>24H</span>
              <span />
            </div>
            {PAIRS.map(p => (
              <div key={p.pair} className={styles.tableRow}>
                <span className={styles.tablePair}>{p.pair}</span>
                <span className={styles.tablePrice}>{p.price.toFixed(p.price > 10 ? 2 : 4)}</span>
                <span className={p.change >= 0 ? styles.tableUp : styles.tableDown}>
                  {p.change >= 0 ? '+' : ''}{p.change.toFixed(2)}%
                </span>
                <Link to="/register" className={styles.tableBtn}>Trade</Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ── */}
      <section className={styles.cta}>
        <div className={styles.container}>
          <div className={styles.ctaBox}>
            <p className={styles.sectionPre}>START NOW</p>
            <h2 className={styles.ctaH2}>Ready to trade?</h2>
            <p className={styles.ctaDesc}>
              Create your account in seconds and start with a virtual balance of 100,000 DA.
            </p>
            <Link to="/register" className={styles.btnPrimary}>Create free account</Link>
          </div>
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className={styles.footer}>
        <div className={styles.container}>
          <div className={styles.footerInner}>
            <div className={styles.footerLogo}>
              <span className={styles.logoZ}>Z</span>
              <span>ZIZZ</span>
            </div>
            <p className={styles.footerNote}>
              © {new Date().getFullYear()} Zizz — Demo platform. Virtual funds only.
            </p>
          </div>
        </div>
      </footer>

    </div>
  );
}

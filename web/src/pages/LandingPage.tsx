import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import EarthGlobe from '../components/EarthGlobe';
import { LogoLockup } from '../components/Logo';
import { CURRENCY_CODES, CURRENCY_TABLE, RATES_AS_OF, parallelPremiumPct } from '../data/currencies';
import { COUNTRIES } from '../data/countries';
import styles from './LandingPage.module.css';

/**
 * Parallel / Black market rates (Square Port-Saïd street benchmark).
 * Real liquidity, NOT artificially pegged official bank rates.
 */
const BLACK_MARKET_PAIRS = [
  { pair: 'EUR/DZD', price: 245.50, change: +0.65, label: 'Square Parallel' },
  { pair: 'USD/DZD', price: 228.00, change: +0.44, label: 'Square Parallel' },
  { pair: 'GBP/DZD', price: 290.00, change: +0.28, label: 'Square Parallel' },
  { pair: 'CHF/DZD', price: 262.50, change: +0.38, label: 'Franc Suisse' },
  { pair: 'CAD/DZD', price: 168.20, change: +0.12, label: 'Parallel' },
  { pair: 'AED/DZD', price: 62.10,  change: +0.16, label: 'Dubai Street' },
  { pair: 'SAR/DZD', price: 60.80,  change: +0.10, label: 'Riyal Street' },
  { pair: 'KWD/DZD', price: 742.00, change: +0.05, label: 'Kuwaiti Dinar' },
  { pair: 'EUR/USD', price: 1.0768, change: +0.22, label: 'Global Spot' },
  { pair: 'GBP/USD', price: 1.2719, change: -0.11, label: 'Global Spot' },
  { pair: 'USD/CHF', price: 0.8686, change: +0.14, label: 'Global Spot' },
];

/** The DZD pairs carried in the hero board, above the fold. */
const HERO_BOARD = BLACK_MARKET_PAIRS.filter(p => p.pair.endsWith('/DZD')).slice(0, 6);

/** Street premium over the official bank rate, straight from the rate table. */
const STREET_PREMIUM = parallelPremiumPct('DZD') ?? 0;

/** Worked example behind the premium, derived so it cannot contradict the table. */
const SPREAD_SAMPLE_USD = 1000;
const DZD_OFFICIAL_PER_USD = CURRENCY_TABLE['DZD']?.officialUnitsPerUsd ?? 0;
const DZD_STREET_PER_USD = CURRENCY_TABLE['DZD']?.unitsPerUsd ?? 0;
const BANK_DA = SPREAD_SAMPLE_USD * DZD_OFFICIAL_PER_USD;
const STREET_DA = SPREAD_SAMPLE_USD * DZD_STREET_PER_USD;
const da = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });

const FEATURES = [
  { n: '01', title: 'Black Market Parity', desc: 'Real parallel market valuations (Square Port-Saïd benchmark). Trade at actual market clearing prices rather than fixed bank pegs.' },
  { n: '02', title: 'Country-Denominated Credit Card', desc: 'Your primary account is backed by a sleek virtual titanium credit card in your home currency, preloaded with 100,000 DZD parity value.' },
  { n: '03', title: 'Sub-Wallets in Hard Currencies', desc: 'Instant dedicated sub-wallets in Euro, US Dollar, British Pound, Swiss Franc, Canadian Dollar, UAE Dirham, and Saudi Riyal.' },
  { n: '04', title: 'Instant Execution', desc: 'Zero slippage. Every order executes in milliseconds against true street depth with automated balance rebalancing.' },
  { n: '05', title: 'Intelligent AI Market Desk', desc: 'Deep parallel market intelligence, live conversion math, inflation tracking, and currency arbitrage strategies.' },
  { n: '06', title: 'Universal Sovereign Access', desc: 'Designed for global diaspora and traders across all sovereign nations (excluding Israel) with automated currency conversion.' },
];

/* ── Continuous ticker ── */
function Ticker() {
  const items = [...BLACK_MARKET_PAIRS, ...BLACK_MARKET_PAIRS, ...BLACK_MARKET_PAIRS];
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
            <span className={styles.tickerTag}>{p.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ── Animated sparkline ── */
function Sparkline() {
  const pts = [238, 240, 239, 242, 241, 243, 242, 244, 243, 245, 244, 245.5];
  const W = 280, H = 64;
  const xs = pts.map((_, i) => (i / (pts.length - 1)) * W);
  const min = Math.min(...pts), max = Math.max(...pts);
  const ys = pts.map(v => H - ((v - min) / (max - min)) * (H - 12) - 6);
  const d = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${ys[i].toFixed(1)}`).join(' ');
  const area = `${d} L${W} ${H} L0 ${H} Z`;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className={styles.sparkline}>
      <defs>
        <linearGradient id="sg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#sg)" />
      <path d={d} fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={xs[xs.length - 1]} cy={ys[ys.length - 1]} r="3" fill="#fff" />
    </svg>
  );
}

/* ── Counter ── */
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
          <LogoLockup to="/" />

          <div className={styles.navLinks}>
            <a href="#features">Features</a>
            <a href="#how">How It Works</a>
            <a href="#rates">Parallel Markets</a>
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
            <a href="#how" onClick={() => setMenuOpen(false)}>How It Works</a>
            <a href="#rates" onClick={() => setMenuOpen(false)}>Parallel Markets</a>
            <Link to="/login" onClick={() => setMenuOpen(false)}>Sign in</Link>
            <Link to="/register" className={styles.navCta} onClick={() => setMenuOpen(false)}>Get started</Link>
          </div>
        )}
      </nav>

      {/* ── Ticker ── */}
      <Ticker />

      {/* ── Hero with Big Planet Earth ── */}
      <section className={styles.hero}>
        <div className={styles.heroInner}>
          {/* Left Column: Headline and CTAs */}
          <div className={styles.heroLeft}>
            <p className={styles.heroPre}>PARALLEL CURRENCY EXCHANGE</p>
            <h1 className={styles.heroH1}>
              Black Market Rates.<br />
              <em>Real Street Depth.</em>
            </h1>
            <p className={styles.heroDesc}>
              No artificial bank pegs. Trade EUR, USD, GBP, CHF, CAD, AED, and SAR at live Square Port-Saïd parallel valuations. Includes a virtual card preloaded in your local currency.
            </p>
            <div className={styles.heroBtns}>
              <Link to="/register" className={styles.btnPrimary}>Open Account</Link>
              <Link to="/login" className={styles.btnGhost}>Enter Terminal →</Link>
            </div>
            <div className={styles.heroMetrics}>
              <div className={styles.heroMetric}>
                <span className={styles.heroMetricVal}><Counter to={245} />.5</span>
                <span className={styles.heroMetricLabel}>EUR/DZD Parallel</span>
              </div>
              <div className={styles.heroMetricDivider} />
              <div className={styles.heroMetric}>
                <span className={styles.heroMetricVal}><Counter to={228} />.0</span>
                <span className={styles.heroMetricLabel}>USD/DZD Parallel</span>
              </div>
              <div className={styles.heroMetricDivider} />
              <div className={styles.heroMetric}>
                <span className={styles.heroMetricVal}><Counter to={100} />k</span>
                <span className={styles.heroMetricLabel}>DA Parity Credit</span>
              </div>
            </div>
          </div>

          {/* Right Column: Big Animated Planet Earth + Overlay Rate Card */}
          <div className={styles.heroRight}>
            <div className={styles.globeContainer}>
              <EarthGlobe />
            </div>

            {/* Overlaid Black Market Live Card */}
            <div className={styles.floatingCard}>
              <div className={styles.fcTop}>
                <div>
                  <div className={styles.fcTag}>PARALLEL STREET RATE</div>
                  <div className={styles.fcPair}>EUR / DZD</div>
                </div>
                <div className={styles.fcBadge}>SQUARE LIVE</div>
              </div>
              <div className={styles.fcPrice}>245.50 DA</div>
              <Sparkline />
              <div className={styles.fcGrid}>
                <div>
                  <div className={styles.fcMeta}>SQUARE BUY</div>
                  <div className={styles.fcVal}>244.00</div>
                </div>
                <div>
                  <div className={styles.fcMeta}>SQUARE SELL</div>
                  <div className={styles.fcVal}>247.00</div>
                </div>
                <div>
                  <div className={styles.fcMeta}>BANK SPREAD</div>
                  {/* Derived, so this cannot drift from the board or the rate table. */}
                  <div className={styles.fcVal} style={{ color: '#fff' }}>+{STREET_PREMIUM.toFixed(1)}%</div>
                </div>
              </div>
              <Link to="/register" className={styles.fcButton}>Trade at 245.50 DA</Link>
            </div>
          </div>
        </div>

        {/* Live board: fills the space under the hero and puts real prices above the fold. */}
        <div className={styles.heroBoard}>
          <div className={styles.boardHead}>
            <span className={styles.boardTitle}>PARALLEL BOARD</span>
            <span className={styles.boardLive}>
              <i className={styles.boardDot} />LIVE · SQUARE PORT-SA&Iuml;D
            </span>
          </div>
          <div className={styles.boardGrid}>
            {HERO_BOARD.map(p => (
              <Link to="/register" key={p.pair} className={styles.boardTile}>
                <span className={styles.boardPair}>{p.pair}</span>
                <span className={styles.boardPrice}>{p.price.toFixed(2)}</span>
                <span className={p.change >= 0 ? styles.boardUp : styles.boardDown}>
                  {p.change >= 0 ? '+' : ''}{p.change.toFixed(2)}%
                </span>
              </Link>
            ))}
          </div>
          <div className={styles.boardFoot}>
            <span><strong>{CURRENCY_CODES.length}</strong> currencies</span>
            <span className={styles.boardSep} />
            <span><strong>{COUNTRIES.length}</strong> countries</span>
            <span className={styles.boardSep} />
            <span>street over bank <strong>+{STREET_PREMIUM.toFixed(1)}%</strong></span>
            <span className={styles.boardSep} />
            <span>rates as of <strong>{RATES_AS_OF}</strong></span>
          </div>
        </div>
      </section>

      {/* ── Features ── */}
      <section className={styles.features} id="features">
        <div className={styles.container}>
          <div className={styles.sectionHeader}>
            <p className={styles.sectionPre}>INFRASTRUCTURE</p>
            <h2 className={styles.sectionH2}>Built for real-world currency dynamics.</h2>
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

      {/* ── Bank vs street ── */}
      <section className={styles.spread} id="spread">
        <div className={styles.container}>
          <div className={styles.sectionHeader}>
            <p className={styles.sectionPre}>THE GAP</p>
            <h2 className={styles.sectionH2}>What the official rate costs you.</h2>
          </div>
          <div className={styles.spreadGrid}>
            <div className={styles.spreadCard}>
              <span className={styles.spreadLabel}>OFFICIAL BANK RATE</span>
              <span className={styles.spreadRate}>{DZD_OFFICIAL_PER_USD.toFixed(2)} DA / $</span>
              <div className={styles.spreadBarTrack}>
                <div
                  className={styles.spreadBarDim}
                  style={{ width: `${(BANK_DA / STREET_DA) * 100}%` }}
                />
              </div>
              <span className={styles.spreadOut}>{da(BANK_DA)} DA</span>
              <span className={styles.spreadFoot}>for ${da(SPREAD_SAMPLE_USD)}</span>
            </div>

            <div className={`${styles.spreadCard} ${styles.spreadCardLive}`}>
              <span className={styles.spreadLabel}>SQUARE STREET RATE</span>
              <span className={styles.spreadRate}>{DZD_STREET_PER_USD.toFixed(2)} DA / $</span>
              <div className={styles.spreadBarTrack}>
                <div className={styles.spreadBarLive} style={{ width: '100%' }} />
              </div>
              <span className={styles.spreadOut}>{da(STREET_DA)} DA</span>
              <span className={styles.spreadFoot}>for ${da(SPREAD_SAMPLE_USD)}</span>
            </div>

            <div className={styles.spreadDelta}>
              <span className={styles.spreadLabel}>YOU LOSE AT THE BANK</span>
              <span className={styles.spreadDeltaVal}>{da(STREET_DA - BANK_DA)} DA</span>
              <span className={styles.spreadDeltaPct}>+{STREET_PREMIUM.toFixed(1)}% more on the street</span>
              <p className={styles.spreadNote}>
                On every ${da(SPREAD_SAMPLE_USD)} exchanged. Zizz quotes the street side, so the
                gap stays with you instead of the counter.
              </p>
              <Link to="/register" className={styles.btnPrimary}>Open Account</Link>
            </div>
          </div>
        </div>
      </section>

      {/* ── Process ── */}
      <section className={styles.process} id="how">
        <div className={styles.container}>
          <div className={styles.sectionHeader}>
            <p className={styles.sectionPre}>WORKFLOW</p>
            <h2 className={styles.sectionH2}>Simple onboarding in three steps.</h2>
          </div>
          <div className={styles.processGrid}>
            {[
              {
                n: '01',
                t: 'Select Your Country',
                d: 'Choose your home country (supported globally, excluding Israel). Your primary wallet is immediately denominated in your domestic currency.',
              },
              {
                n: '02',
                t: 'Receive Starting Credit',
                d: 'Your account is credited with the exact black market equivalent of 100,000 DZD in your national currency, attached to a virtual credit card.',
              },
              {
                n: '03',
                t: 'Trade Between Hard Currencies',
                d: 'Swap instantly into Euro, US Dollar, British Pound, Swiss Franc, or Arab Gulf currencies at true street prices with zero bank intervention.',
              },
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

      {/* ── Markets Table (Black Market) ── */}
      <section className={styles.markets} id="rates">
        <div className={styles.container}>
          <div className={styles.sectionHeader}>
            <p className={styles.sectionPre}>LIVE ORDER DEPTH</p>
            <h2 className={styles.sectionH2}>Square Port-Saïd Parallel Market Rates.</h2>
          </div>
          <div className={styles.marketsTable}>
            <div className={styles.tableHead}>
              <span>CURRENCY PAIR</span>
              <span>PARALLEL PRICE</span>
              <span>24H SHIFT</span>
              <span>BENCHMARK</span>
              <span />
            </div>
            {BLACK_MARKET_PAIRS.map(p => (
              <div key={p.pair} className={styles.tableRow}>
                <span className={styles.tablePair}>{p.pair}</span>
                <span className={styles.tablePrice}>{p.price.toFixed(p.price > 10 ? 2 : 4)}</span>
                <span className={p.change >= 0 ? styles.tableUp : styles.tableDown}>
                  {p.change >= 0 ? '+' : ''}{p.change.toFixed(2)}%
                </span>
                <span className={styles.tableBench}>{p.label}</span>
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
            <p className={styles.sectionPre}>SOVEREIGN PARALLEL TRADING</p>
            <h2 className={styles.ctaH2}>Ready to access real market liquidity?</h2>
            <p className={styles.ctaDesc}>
              Create your account in seconds. Select your country and start with 100,000 DA purchasing power equivalent on your virtual card.
            </p>
            <Link to="/register" className={styles.btnPrimary}>Create Free Account</Link>
            <div className={styles.ctaStats}>
              <div className={styles.ctaStat}>
                <span className={styles.ctaStatVal}>{CURRENCY_CODES.length}</span>
                <span className={styles.ctaStatLabel}>CURRENCIES QUOTED</span>
              </div>
              <div className={styles.ctaStat}>
                <span className={styles.ctaStatVal}>{COUNTRIES.length}</span>
                <span className={styles.ctaStatLabel}>COUNTRIES SUPPORTED</span>
              </div>
              <div className={styles.ctaStat}>
                <span className={styles.ctaStatVal}>+{STREET_PREMIUM.toFixed(1)}%</span>
                <span className={styles.ctaStatLabel}>STREET OVER BANK</span>
              </div>
              <div className={styles.ctaStat}>
                <span className={styles.ctaStatVal}>100k</span>
                <span className={styles.ctaStatLabel}>DA STARTING CREDIT</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className={styles.footer}>
        <div className={styles.container}>
          <div className={styles.footerTop}>
            <div className={styles.footerBrand}>
              <LogoLockup />
              <p className={styles.footerTag}>
                Parallel currency exchange priced at Square Port-Sa&iuml;d street benchmarks,
                never at official bank pegs.
              </p>
            </div>
            <div className={styles.footerCols}>
              <div className={styles.footerCol}>
                <span className={styles.footerColTitle}>PLATFORM</span>
                <a href="#features">Features</a>
                <a href="#how">How it works</a>
                <a href="#rates">Parallel markets</a>
              </div>
              <div className={styles.footerCol}>
                <span className={styles.footerColTitle}>ACCOUNT</span>
                <Link to="/register">Open account</Link>
                <Link to="/login">Enter terminal</Link>
              </div>
              <div className={styles.footerCol}>
                <span className={styles.footerColTitle}>MARKETS</span>
                {HERO_BOARD.slice(0, 3).map(p => (
                  <Link to="/register" key={p.pair}>{p.pair}</Link>
                ))}
              </div>
              <div className={styles.footerCol}>
                <span className={styles.footerColTitle}>BENCHMARK</span>
                <span className={styles.footerMeta}>Square Port-Sa&iuml;d</span>
                <span className={styles.footerMeta}>Rates as of {RATES_AS_OF}</span>
                <span className={styles.footerMeta}>{CURRENCY_CODES.length} currencies</span>
              </div>
            </div>
          </div>
          <div className={styles.footerInner}>
            <p className={styles.footerNote}>
              © {new Date().getFullYear()} Zizz — Parallel exchange platform. All street rates calibrated to Square Port-Saïd benchmarks.
            </p>
            <p className={styles.footerNote}>Demo platform. Not a licensed money service business.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

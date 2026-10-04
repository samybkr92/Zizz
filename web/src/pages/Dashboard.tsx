import { useState, useEffect, useCallback, useRef, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import styles from './Dashboard.module.css';

const API = import.meta.env.VITE_API_URL ?? '';

interface Wallet { currency: string; balance: number; }
interface Quote { pair: string; price: number; change24h: number; }

function fmt(n: number, d = 2) {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
}

// Candlestick model for SUI
interface Candle {
  open: number;
  close: number;
  high: number;
  low: number;
}

function generateSuiCandles(): Candle[] {
  const data: Candle[] = [];
  let p = 7.15;
  const target = [7.20, 7.35, 7.28, 7.42, 7.38, 7.50, 7.45, 7.62, 7.55, 7.70, 7.60, 7.82, 7.75, 7.68, 7.55];
  for (let i = 0; i < 42; i++) {
    const open = p;
    const t = target[i % target.length];
    const close = p + (t - p) * 0.4 + (Math.random() - 0.48) * 0.12;
    const high = Math.max(open, close) + Math.random() * 0.08;
    const low = Math.min(open, close) - Math.random() * 0.08;
    data.push({ open, close, high, low });
    p = close;
  }
  return data;
}

function CandlestickChart({ candles }: { candles: Candle[] }) {
  const w = 560;
  const h = 200;
  const prices = candles.flatMap(c => [c.high, c.low]);
  const minP = 7.00;
  const maxP = 8.00;
  const range = maxP - minP;
  const pad = 10;
  const cw = (w - pad * 2) / candles.length;

  function py(p: number) {
    return h - ((p - minP) / range) * (h - 20) - 10;
  }

  const activeY = py(7.55);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={styles.candlestickChart} preserveAspectRatio="none">
      {/* Active price horizontal dashed guideline */}
      <line x1={0} y1={activeY} x2={w} y2={activeY} stroke="#333333" strokeDasharray="3 3" strokeWidth={1} />

      {candles.map((c, i) => {
        const x = pad + i * cw + cw / 2;
        const isUp = c.close >= c.open;
        const color = isUp ? '#ffffff' : '#444444';
        const bodyY = py(Math.max(c.open, c.close));
        const bodyH = Math.max(Math.abs(py(c.open) - py(c.close)), 2);

        return (
          <g key={i}>
            {/* wick */}
            <line x1={x} y1={py(c.high)} x2={x} y2={py(c.low)} stroke={color} strokeWidth={1} />
            {/* body */}
            <rect
              x={x - Math.max(cw * 0.35, 2)}
              y={bodyY}
              width={Math.max(cw * 0.7, 4)}
              height={bodyH}
              fill={isUp ? '#ffffff' : '#141414'}
              stroke={color}
              strokeWidth={1}
              rx={1}
            />
          </g>
        );
      })}
    </svg>
  );
}

// Activity Heatmap
function Heatmap() {
  const cells = [
    0.2, 0.4, 0.9, 0.1, 0.8, 0.3, 0.9, 0.5, 0.2, 0.7, 0.3, 0.1,
    0.3, 0.8, 0.2, 0.6, 0.3, 0.9, 0.4, 0.8, 0.1, 0.5, 0.9, 0.3,
    0.7, 0.2, 0.8, 0.4, 0.9, 0.1, 0.7, 0.3, 0.8, 0.2, 0.6, 0.9,
    0.4, 0.9, 0.1, 0.7, 0.2, 0.8, 0.5, 0.9, 0.3, 0.7, 0.1, 0.8,
  ];

  return (
    <div className={styles.heatmap}>
      {cells.map((v, i) => (
        <div
          key={i}
          className={`${styles.heatmapCell} ${v > 0.75 ? styles.heatmapCellHigh : v > 0.4 ? styles.heatmapCellMid : styles.heatmapCellLow}`}
        />
      ))}
    </div>
  );
}

// Dot Matrix Allocation (Screen 2)
function DotMatrix() {
  // 18 columns x 4 rows = 72 dots
  // USDT 35% (25 dots #fff), ETH 32.5% (23 dots #888), SUI 20.5% (15 dots #555), UNI 10% (9 dots #333)
  const dots = [
    ...Array(25).fill('#ffffff'),
    ...Array(23).fill('#888888'),
    ...Array(15).fill('#555555'),
    ...Array(9).fill('#333333'),
  ];

  return (
    <div className={styles.dotMatrixGrid}>
      {dots.map((color, i) => (
        <div key={i} className={styles.dotMatrixCell} style={{ background: color }} />
      ))}
    </div>
  );
}

export default function Dashboard() {
  const { user, token, logout } = useAuth();
  const navigate = useNavigate();

  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [activeTf, setActiveTf] = useState('1H');
  const [activeCategory, setActiveCategory] = useState<'Crypto' | 'DeFi' | 'NFT' | 'Web3'>('Crypto');
  const [aiOpen, setAiOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // AI chat messages
  const [messages, setMessages] = useState<Array<{ sender: 'user' | 'ai'; text: string; time: string; cards?: boolean }>>([
    { sender: 'user', text: 'Give me a forecast for the SUI coin', time: '15:01' },
    { sender: 'ai', text: 'Sure! SUI is currently trading at $7.55, with a 24h change of +2.8%. Based on recent trends and volume inflows, short-term momentum appears bullish.', time: '15:01' },
    { sender: 'user', text: 'Thanks! Can you recommend which coin I should buy?', time: '15:05' },
    { sender: 'ai', text: 'Certainly! Here are the crypto categories currently showing the strongest momentum and growth potential:', time: '15:05', cards: true },
  ]);
  const [inputText, setInputText] = useState('');

  const candles = useRef(generateSuiCandles()).current;

  const defaultAssets = [
    { name: 'USDT', symbol: 'T', price: 1.00, change: -0.10, balance: 125322, value: 125322 },
    { name: 'ETH', symbol: '◆', price: 2568.20, change: -5.20, balance: 43.74, value: 112325 },
    { name: 'SUI', symbol: '💧', price: 2.96, change: +12.25, balance: 25547.2974, value: 75620 },
    { name: 'UNI', symbol: '🦄', price: 8.00, change: +3.40, balance: 5234.68, value: 41877 },
    { name: 'DZD', symbol: 'DA', price: 0.0073, change: +0.45, balance: 100000, value: 730 },
  ];

  const fetchData = useCallback(async () => {
    if (!token) return;
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [rW, rQ] = await Promise.all([
        fetch(`${API}/api/wallets`, { headers }).catch(() => null),
        fetch(`${API}/api/quotes`).catch(() => null),
      ]);
      if (rW && rW.ok) {
        const data = await rW.json();
        if (data.wallets && data.wallets.length > 0) setWallets(data.wallets);
      }
      if (rQ && rQ.ok) {
        const qData = await rQ.json();
        if (qData.quotes) setQuotes(qData.quotes);
      }
    } catch {
      // Keep state resilient
    }
  }, [token]);

  useEffect(() => {
    fetchData();
    const id = setInterval(fetchData, 4000);
    return () => clearInterval(id);
  }, [fetchData]);

  function handleLogout() {
    logout();
    navigate('/');
  }

  function handleSendMessage(e: FormEvent) {
    e.preventDefault();
    if (!inputText.trim()) return;
    const userMsg = inputText.trim();
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setMessages(prev => [...prev, { sender: 'user', text: userMsg, time }]);
    setInputText('');

    setTimeout(() => {
      let reply = "Based on algorithmic analysis of volume and order book depth, market volatility is expected to remain stable over the next 4 hours.";
      const lower = userMsg.toLowerCase();
      if (lower.includes('sui') || lower.includes('forecast')) {
        reply = "SUI is holding support at $7.25 with resistance at $7.80. Key buy volume has increased by +15,256$ in the last 24h.";
      } else if (lower.includes('buy') || lower.includes('recommend')) {
        reply = "Currently Solana Ecosystem and Layer-1 protocols are showing positive net inflows. Consider DCA strategies around current support levels.";
      } else if (lower.includes('dzd') || lower.includes('algeria') || lower.includes('eur')) {
        reply = "EUR/DZD is trading at 156.70 (+0.68%). USD/DZD is steady at 134.85 with healthy liquidity.";
      }
      setMessages(prev => [...prev, { sender: 'ai', text: reply, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }]);
    }, 600);
  }

  const initials = (user?.name ?? 'Nollan').charAt(0).toUpperCase();

  return (
    <div className={styles.page}>
      {/* ── Sidebar ── */}
      <aside className={styles.sidebar}>
        <div className={styles.sidebarLogo}>Z</div>
        <button className={`${styles.sidebarIcon} ${styles.sidebarIconActive}`} title="Trade / Candlesticks">⌂</button>
        <button className={styles.sidebarIcon} title="Portfolio">◑</button>
        <button className={styles.sidebarIcon} title="Analytics / Heatmap">⇄</button>
        <button className={`${styles.sidebarIcon} ${aiOpen ? styles.sidebarIconActive : ''}`} title="AI Assistant" onClick={() => setAiOpen(v => !v)}>✦</button>
        <div className={styles.sidebarBottom}>
          <button className={styles.sidebarIcon} title="Settings">⚙</button>
          <button className={styles.sidebarIcon} title="Logout" onClick={handleLogout}>⏻</button>
        </div>
      </aside>

      {/* ── Main ── */}
      <div className={styles.main}>
        {/* Topbar */}
        <header className={styles.topbar}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className={styles.avatar}>{initials}</div>
            <div className={styles.userInfo}>
              <div className={styles.userName}>{user?.name ?? 'Nollan'}</div>
              <div className={styles.userAddress}>{user?.email ?? '0x4a7B...Cef1'}</div>
            </div>
          </div>

          <div className={styles.searchBar}>
            <span className={styles.searchIcon}>🔍</span>
            <input
              type="text"
              placeholder="Search any token"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
            <span className={styles.searchKbd}>/</span>
          </div>

          <div className={styles.topbarRight}>
            <button className={styles.topbarBtn} title="AI Assistant" onClick={() => setAiOpen(true)}>✦</button>
            <button className={styles.topbarBtn} title="Notifications">🔔</button>
            <button className={styles.topbarBtn} title="Messages" onClick={() => setAiOpen(true)}>💬</button>
          </div>
        </header>

        {/* Content (Screen 1 & 2) */}
        <div className={styles.content}>
          {/* Left column — Candlestick & Volume (Screen 1) */}
          <div className={styles.contentLeft}>
            {/* Chart Card */}
            <div className={styles.chartCard}>
              <div className={styles.chartHeader}>
                <div className={styles.chartPair}>
                  <div className={styles.pairIcon}>💧</div>
                  <span className={styles.pairName}>SUI</span>
                  <div className={styles.pairTf}>
                    {['1M', '15M', '1H', '4H', '1D', '1W', 'auto'].map(tf => (
                      <button
                        key={tf}
                        className={`${styles.tfBtn} ${activeTf === tf ? styles.tfBtnActive : ''}`}
                        onClick={() => setActiveTf(tf)}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>
                </div>
                <div className={styles.chartControls}>
                  <button className={styles.chartControlBtn} title="Indicators">∞</button>
                  <button className={styles.chartControlBtn} title="Events">▤</button>
                  <button className={styles.chartControlBtn} title="Settings">⚙</button>
                  <button className={styles.chartControlBtn} title="Fullscreen">⛶</button>
                </div>
              </div>

              {/* Chart with Right Y-Axis */}
              <div className={styles.chartAreaWrap}>
                <div className={styles.chartArea}>
                  <CandlestickChart candles={candles} />
                </div>
                <div className={styles.chartYAxis}>
                  <span>8,00</span>
                  <span>7,75</span>
                  <span className={styles.chartYPriceActive}>7,55</span>
                  <span>7,25</span>
                  <span>7,00</span>
                </div>
              </div>

              <div className={styles.chartXAxis}>
                {['10am', '6pm', '2am', '6am', 'auto'].map(l => (
                  <span key={l} className={styles.chartXLabel}>{l}</span>
                ))}
              </div>
            </div>

            {/* Buys/Sells Volume */}
            <div className={styles.volumeCard}>
              <div className={styles.volumeHeader}>
                <span className={styles.volumeTitle}>Buys/Sells Volume</span>
                <span className={styles.sectionBadge}>1M</span>
              </div>
              <div className={styles.volumeStats}>
                <div className={styles.volumeStat}>
                  <span className={styles.volumeStatLabel}>Txns</span>
                  <span className={styles.volumeStatValue}>45,447</span>
                </div>
                <div className={styles.volumeStat}>
                  <span className={styles.volumeStatLabel}>Chain Fees</span>
                  <span className={styles.volumeStatValue}>2.1M$</span>
                </div>
                <div className={styles.volumeStat}>
                  <span className={styles.volumeStatLabel}>Net Buy</span>
                  <span className={`${styles.volumeStatValue} ${styles.volumeStatGreen}`}>+15,256$</span>
                </div>
              </div>

              {/* Volume Bar Chart with Y-Axis */}
              <div style={{ display: 'flex', gap: 12, alignItems: 'stretch' }}>
                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                  <span>20k</span>
                  <span>15k</span>
                  <span>10k</span>
                  <span>5k</span>
                  <span>1k</span>
                </div>
                <div style={{ flex: 1 }}>
                  <svg viewBox="0 0 450 70" style={{ width: '100%', height: 70 }}>
                    <defs>
                      <pattern id="hatch" width="4" height="4" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                        <line x1="0" y1="0" x2="0" y2="4" stroke="#444" strokeWidth="1.5" />
                      </pattern>
                    </defs>
                    {/* Bars for Mar, Apr, May, Jun, Jul */}
                    {[
                      { x: 20, w: 22, h: 42, fill: '#ffffff' },
                      { x: 50, w: 14, h: 28, fill: 'url(#hatch)' },
                      { x: 80, w: 22, h: 56, fill: '#ffffff' },
                      { x: 110, w: 14, h: 35, fill: 'url(#hatch)' },
                      { x: 140, w: 22, h: 48, fill: '#ffffff' },
                      { x: 170, w: 14, h: 22, fill: 'url(#hatch)' },
                      { x: 200, w: 22, h: 62, fill: '#ffffff' },
                      { x: 230, w: 14, h: 40, fill: 'url(#hatch)' },
                      { x: 260, w: 22, h: 52, fill: '#ffffff' },
                      { x: 290, w: 14, h: 30, fill: 'url(#hatch)' },
                      { x: 320, w: 22, h: 58, fill: '#ffffff' },
                      { x: 350, w: 14, h: 44, fill: 'url(#hatch)' },
                      { x: 380, w: 22, h: 65, fill: '#ffffff' },
                      { x: 410, w: 14, h: 48, fill: 'url(#hatch)' },
                    ].map((b, i) => (
                      <rect key={i} x={b.x} y={70 - b.h} width={b.w} height={b.h} fill={b.fill} rx={2} />
                    ))}
                  </svg>
                  <div className={styles.chartXAxis} style={{ paddingRight: 0, marginTop: 4 }}>
                    {['Mar', 'Apr', 'May', 'Jun', 'Jul'].map(m => (
                      <span key={m} className={styles.chartXLabel}>{m}</span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right column — Portfolio (Screen 2) */}
          <div className={styles.contentRight}>
            <div className={styles.portfolioCard}>
              <div className={styles.portfolioHeader}>
                <span className={styles.portfolioTitle}>Portfolio</span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button className="btn btn-sm" style={{ background: '#1c1c1c', border: '1px solid #2a2a2a', color: '#ffffff', fontSize: 11, padding: '4px 10px', borderRadius: 6 }}>
                    ⊕ Buy USDT
                  </button>
                  <button className={styles.topbarBtn} style={{ width: 28, height: 28 }}>↓</button>
                  <button className={styles.topbarBtn} style={{ width: 28, height: 28 }}>···</button>
                </div>
              </div>

              {/* Portfolio Stats (Today / Month / Year) */}
              <div className={styles.portfolioStats}>
                <div className={styles.portfolioStat}>
                  <span className={styles.portfolioStatLabel}>Today</span>
                  <span className={styles.portfolioStatValue}>3,585$</span>
                  <span className={`${styles.portfolioStatChange} ${styles.portfolioStatChangeGreen}`}>↑ 25.50%</span>
                </div>
                <div className={styles.portfolioStat}>
                  <span className={styles.portfolioStatLabel}>Month</span>
                  <span className={styles.portfolioStatValue}>12,005$</span>
                  <span className={`${styles.portfolioStatChange} ${styles.portfolioStatChangeRed}`}>↓ 5.50%</span>
                </div>
                <div className={styles.portfolioStat}>
                  <span className={styles.portfolioStatLabel}>Year</span>
                  <span className={styles.portfolioStatValue}>125,000$</span>
                  <span className={`${styles.portfolioStatChange} ${styles.portfolioStatChangeGreen}`}>↑ 25.50%</span>
                </div>
              </div>

              {/* Dot Matrix Pixel Allocation */}
              <DotMatrix />

              {/* Allocation Legend */}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-dim)', marginBottom: 16 }}>
                <span><span style={{ color: '#fff' }}>■</span> USDT 35%</span>
                <span><span style={{ color: '#888' }}>■</span> ETH 32.5%</span>
                <span><span style={{ color: '#555' }}>■</span> SUI 20.5%</span>
                <span><span style={{ color: '#333' }}>■</span> UNI 10%</span>
              </div>

              {/* 2x2 Category Pills */}
              <div className={styles.categoryGrid}>
                {[
                  { name: 'Crypto', change: '+20.1%', green: true },
                  { name: 'DeFi', change: '-4.1%', green: false },
                  { name: 'NFT', change: '-14.1%', green: false },
                  { name: 'Web3', change: '-53.1%', green: false },
                ].map(c => (
                  <div
                    key={c.name}
                    className={styles.categoryPill}
                    style={{ borderColor: activeCategory === c.name ? '#ffffff' : '#222222', cursor: 'pointer' }}
                    onClick={() => setActiveCategory(c.name as any)}
                  >
                    <span>📁 {c.name}</span>
                    <span style={{ color: c.green ? '#00d4a0' : '#ff4757', fontWeight: 700 }}>{c.change}</span>
                  </div>
                ))}
              </div>

              {/* Assets Section Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 700, fontSize: 13 }}>Assets</span>
                  <span style={{ fontSize: 11, color: 'var(--text-dim)', background: '#1c1c1c', padding: '2px 8px', borderRadius: 4, cursor: 'pointer' }}>+ Add coin</span>
                </div>
                <span style={{ fontSize: 11, color: 'var(--text-muted)', cursor: 'pointer' }}>Sort by Value ↓</span>
              </div>

              {/* Asset List */}
              <div className={styles.assetList}>
                {defaultAssets.map(a => (
                  <div key={a.name} className={styles.assetRow}>
                    <div className={styles.assetIcon}>{a.symbol}</div>
                    <div className={styles.assetInfo}>
                      <div className={styles.assetName}>{a.name}</div>
                      <div className={styles.assetSub}>
                        {a.price}$ <span style={{ color: a.change >= 0 ? '#00d4a0' : '#ff4757', marginLeft: 4 }}>{a.change >= 0 ? '+' : ''}{a.change}%</span>
                      </div>
                    </div>
                    <div className={styles.assetValues}>
                      <div className={styles.assetBalance}>{fmt(a.balance, a.balance < 100 ? 2 : 0)}</div>
                      <div className={styles.assetUsd}>{fmt(a.value, 0)}$</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Row — Holders, Heatmap, Ratio (Screen 3) */}
        <div className={styles.bottomRow}>
          {/* Holders */}
          <div className={styles.holdersCard}>
            <div className={styles.sectionTitle}>
              Holders
              <span className={styles.sectionBadge}>Time Held ▾</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
              <div>
                <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>Cruisers</div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>20 %</div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>Holders</div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>75 %</div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>Traders</div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>5 %</div>
              </div>
            </div>

            {/* Comb lines visualization */}
            <div className={styles.combPattern}>
              {Array.from({ length: 48 }, (_, i) => {
                const isMiddle = i >= 10 && i <= 38;
                return (
                  <div
                    key={i}
                    className={`${styles.combLine} ${isMiddle ? styles.combLineActive : ''}`}
                    style={{ height: `${20 + (i % 6) * 14}%` }}
                  />
                );
              })}
            </div>

            <div className={styles.holdersNumbers}>
              <span>Whales 98.47%</span>
              <span>Others 1.53%</span>
              <span style={{ color: '#ffffff', cursor: 'pointer' }}>See all</span>
            </div>
          </div>

          {/* Transactions Heatmap */}
          <div className={styles.heatmapCard}>
            <div className={styles.sectionTitle}>
              Transactions Heatmap
              <span className={styles.sectionBadge}>1M</span>
            </div>
            <Heatmap />
            <div className={styles.heatmapMonths}>
              {['Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul'].map(m => (
                <span key={m} className={styles.heatmapMonth}>{m}</span>
              ))}
            </div>
          </div>

          {/* Long/Short Ratio */}
          <div className={styles.ratioCard}>
            <div className={styles.sectionTitle}>
              Long/Short Ratio
              <span className={styles.sectionBadge}>1D</span>
            </div>

            {/* Tooltip Card */}
            <div style={{ background: '#171717', border: '1px solid #242424', borderRadius: 8, padding: '8px 12px', fontSize: 11, marginBottom: 10 }}>
              <div style={{ color: 'var(--text-dim)', marginBottom: 2 }}>10 Jul 2025, 8:00</div>
              <div style={{ display: 'flex', gap: 14 }}>
                <span style={{ color: '#ffffff' }}>● Long: 43.42%</span>
                <span style={{ color: '#888888' }}>● Long/Short: 1.1052</span>
              </div>
            </div>

            {/* Smooth dual filled area curves */}
            <svg viewBox="0 0 240 64" style={{ width: '100%', height: 64 }}>
              <defs>
                <linearGradient id="longGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.3" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {/* Short fill */}
              <path d="M0,50 Q40,55 80,48 T160,35 T240,28 L240,64 L0,64 Z" fill="rgba(80,80,80,0.2)" />
              {/* Long fill */}
              <path d="M0,45 Q40,30 80,40 T160,25 T240,15 L240,64 L0,64 Z" fill="url(#longGrad)" />
              {/* Long line */}
              <path d="M0,45 Q40,30 80,40 T160,25 T240,15" fill="none" stroke="#ffffff" strokeWidth="2" />
              {/* Short line */}
              <path d="M0,50 Q40,55 80,48 T160,35 T240,28" fill="none" stroke="#666666" strokeWidth="1.5" />
            </svg>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-dim)', marginTop: 4 }}>
              <span>5 Jul</span>
              <span>7 Jul</span>
              <span>9 Jul</span>
              <span>11 Jul</span>
            </div>
          </div>
        </div>

        {/* ── AI Assistant Modal / Drawer (Screen 4) ── */}
        {aiOpen && (
          <div className={styles.aiModalBackdrop} onClick={() => setAiOpen(false)}>
            <div className={styles.aiModalContent} onClick={e => e.stopPropagation()}>
              <div className={styles.aiHeader}>
                <div className={styles.aiTitle}>
                  <button className={styles.aiCloseBtn} onClick={() => setAiOpen(false)}>←</button>
                  <span>🤖 AI Assistant</span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className={styles.chartControlBtn}>↓</button>
                  <button className={styles.chartControlBtn} onClick={() => setAiOpen(false)}>✕</button>
                </div>
              </div>

              {/* Chat Area */}
              <div className={styles.aiChatArea}>
                {messages.map((m, i) => (
                  <div key={i} className={m.sender === 'user' ? styles.userBubble : styles.aiBubble}>
                    <div>{m.text}</div>

                    {m.cards && (
                      <div className={styles.aiCardsWrap}>
                        <div className={styles.aiCard}>
                          <div className={styles.aiCardName}>Memes</div>
                          <div className={styles.aiCardVal}>+256.40%</div>
                          <svg viewBox="0 0 80 20" style={{ width: '100%', height: 20, marginTop: 4 }}>
                            <path d="M0,18 Q20,15 40,8 T80,2" fill="none" stroke="#00d4a0" strokeWidth="1.8" />
                          </svg>
                        </div>
                        <div className={styles.aiCard}>
                          <div className={styles.aiCardName}>Solana Ecosystem</div>
                          <div className={styles.aiCardVal}>+112.1%</div>
                          <svg viewBox="0 0 80 20" style={{ width: '100%', height: 20, marginTop: 4 }}>
                            <path d="M0,16 Q20,12 40,10 T80,4" fill="none" stroke="#00d4a0" strokeWidth="1.8" />
                          </svg>
                        </div>
                      </div>
                    )}

                    <div className={styles.msgTime}>{m.time}</div>
                  </div>
                ))}
              </div>

              {/* Chat Input */}
              <form onSubmit={handleSendMessage} className={styles.aiInputBar}>
                <button type="button" className={styles.chartControlBtn} title="Attach file">📎</button>
                <input
                  type="text"
                  className={styles.aiInput}
                  placeholder="Enter a message..."
                  value={inputText}
                  onChange={e => setInputText(e.target.value)}
                />
                <button type="submit" className={styles.aiSendBtn} title="Send">➤</button>
              </form>
            </div>
          </div>
        )}

        {/* ── Mobile Bottom Navigation Bar (Screens 1, 2, 3, 4) ── */}
        <nav className={styles.mobileBottomNav}>
          <button className={`${styles.mobileNavBtn} ${!aiOpen ? styles.mobileNavBtnActive : ''}`} onClick={() => setAiOpen(false)}>⌂</button>
          <button className={styles.mobileNavBtn} onClick={() => setAiOpen(false)}>🕒</button>
          <button className={styles.mobileNavBtn} onClick={() => setAiOpen(false)}>💼</button>
          <button className={`${styles.mobileNavBtn} ${aiOpen ? styles.mobileNavBtnActive : ''}`} onClick={() => setAiOpen(true)}>✦</button>
          <button className={styles.mobileNavBtn} onClick={handleLogout}>⚙</button>
        </nav>
      </div>
    </div>
  );
}

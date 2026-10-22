import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useMarket, fetchCandles, type Candle } from '../hooks/useMarket';
import CandleChart from '../components/CandleChart';
import PairStats from '../components/PairStats';
import MoversCard from '../components/MoversCard';
import ConverterPanel from '../components/ConverterPanel';
import AlertsPanel from '../components/AlertsPanel';
import DeskRail from '../components/DeskRail';
import PremiumBoard from '../components/PremiumBoard';
import { useAlerts } from '../hooks/useAlerts';
import CurrencyPicker from '../components/CurrencyPicker';
import MarketDesk from '../components/MarketDesk';
import TradePanel from '../components/TradePanel';
import VirtualCard from '../components/VirtualCard';
import { LogoTile } from '../components/Logo';
import WalletGrid from '../components/WalletGrid';
import RateTable from '../components/RateTable';
import ActivityView from '../components/ActivityView';
import {
  IconActivity, IconAi, IconAlert, IconArrowLeft, IconBell, IconClose, IconLogout,
  IconMarkets, IconPortfolio, IconRefresh, IconSearch, IconSwap,
} from '../components/Icons';
import { amount as fmtAmount, num, pct, rate as fmtRate } from '../utils/format';
import styles from './Dashboard.module.css';

type View = 'exchange' | 'markets' | 'activity' | 'desk';

const TIMEFRAMES: Array<{ id: string; label: string }> = [
  { id: '1m', label: '1M' },
  { id: '1h', label: '1H' },
  { id: '1d', label: '1D' },
];

const NAV: Array<{ id: View; label: string; Icon: (p: { size?: number }) => ReactElement }> = [
  { id: 'exchange', label: 'Exchange', Icon: IconSwap },
  { id: 'markets', label: 'Markets', Icon: IconMarkets },
  { id: 'activity', label: 'Activity', Icon: IconActivity },
  { id: 'desk', label: 'Market desk', Icon: IconAi },
];

export default function Dashboard() {
  const { user, token, logout } = useAuth();
  const navigate = useNavigate();
  const market = useMarket(token);

  const main = user?.main_currency ?? 'DZD';
  const [view, setView] = useState<View>('exchange');
  const [chartBase, setChartBase] = useState('EUR');
  const [chartQuote, setChartQuote] = useState(main === 'EUR' ? 'DZD' : main);
  const [timeframe, setTimeframe] = useState('1h');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [chartLoading, setChartLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [tradeSeed, setTradeSeed] = useState<{ from?: string; to?: string; amount?: number }>({});
  const [deskPrompt, setDeskPrompt] = useState<string | null>(null);

  const mainWallet = market.wallets.find(w => w.currency === main);

  // prices[code] is the USD value of one unit, so a cross is just the ratio.
  const rateOf = useCallback((base: string, quote: string) => {
    const a = market.prices[base] ?? 0;
    const b = market.prices[quote] ?? 0;
    return a > 0 && b > 0 ? a / b : 0;
  }, [market.prices]);

  const { alerts, fired, add: addAlert, remove: removeAlert } = useAlerts(rateOf);

  /* Chart data follows the selected pair and timeframe, and refreshes with the market. */
  const loadCandles = useCallback(async () => {
    if (chartBase === chartQuote) { setCandles([]); setChartLoading(false); return; }
    const rows = await fetchCandles(chartBase, chartQuote, timeframe, timeframe === '1m' ? 120 : 140);
    setCandles(rows);
    setChartLoading(false);
  }, [chartBase, chartQuote, timeframe]);

  useEffect(() => {
    setChartLoading(true);
    void loadCandles();
    const id = setInterval(() => void loadCandles(), 10_000);
    return () => clearInterval(id);
  }, [loadCandles]);

  /** Notifications derived from real state, not a fixed list. */
  const notifications = useMemo(() => {
    const items: Array<{ title: string; detail: string; at: number }> = market.trades.slice(0, 6).map(t => ({
      title: `${t.from_currency} to ${t.to_currency} filled`,
      detail: `${fmtAmount(t.from_amount, t.from_currency)} ${t.from_currency} became ${fmtAmount(t.to_amount, t.to_currency)} ${t.to_currency}`,
      at: t.created_at,
    }));
    const share = market.weeklyLimit > 0 ? (market.weeklyUsed / market.weeklyLimit) * 100 : 0;
    if (share >= 75) {
      items.unshift({
        title: 'Weekly allowance running low',
        detail: `${num(share, 0)}% of your ${num(market.weeklyLimit, 0)} USD weekly limit is used.`,
        at: Date.now(),
      });
    }
    // Alerts that crossed their level go to the top: they are the only item the account
    // explicitly asked to be told about.
    for (const a of fired) {
      items.unshift({
        title: `${a.base}/${a.quote} ${a.direction === 'above' ? 'rose to' : 'fell to'} ${fmtRate(a.level)}`,
        detail: `Your alert on ${a.base}/${a.quote} was triggered.`,
        at: a.firedAt ?? Date.now(),
      });
    }
    const mover = [...market.quotes].sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h))[0];
    if (mover) {
      items.push({
        title: `${mover.pair} moved ${pct(mover.change24h)}`,
        detail: `Now ${fmtRate(mover.price)}, session range ${fmtRate(mover.dayLow)} to ${fmtRate(mover.dayHigh)}.`,
        at: Date.now(),
      });
    }
    return items;
  }, [market.trades, market.weeklyUsed, market.weeklyLimit, market.quotes, fired]);

  const searchHits = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return market.rates
      .filter(r => r.code.toLowerCase().includes(q) || r.name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [search, market.rates]);

  function openChart(base: string, quote: string) {
    setChartBase(base);
    setChartQuote(base === quote ? (base === 'DZD' ? 'EUR' : 'DZD') : quote);
    setView('markets');
  }

  function seedTrade(from?: string, to?: string, tradeAmount?: number) {
    setTradeSeed({ from, to, amount: tradeAmount });
    setView('exchange');
  }

  function handleLogout() {
    logout();
    navigate('/');
  }

  return (
    <div className={styles.page}>
      <aside className={styles.sidebar}>
        <div className={styles.sidebarLogo}><LogoTile size={32} title="Zizz" /></div>
        <nav className={styles.sidebarNav} aria-label="Sections">
          {NAV.map(({ id, label, Icon }) => (
            <button
              key={id}
              className={`${styles.sidebarBtn} ${view === id ? styles.sidebarBtnActive : ''}`}
              onClick={() => setView(id)}
              aria-current={view === id ? 'page' : undefined}
              title={label}
            >
              <Icon size={18} />
              <span className={styles.sidebarTip}>{label}</span>
            </button>
          ))}
        </nav>
        <div className={styles.sidebarFoot}>
          <button className={styles.sidebarBtn} onClick={() => void market.refresh()} title="Refresh data">
            <IconRefresh size={17} />
            <span className={styles.sidebarTip}>Refresh</span>
          </button>
          <button className={styles.sidebarBtn} onClick={handleLogout} title="Sign out">
            <IconLogout size={17} />
            <span className={styles.sidebarTip}>Sign out</span>
          </button>
        </div>
      </aside>

      <div className={styles.main}>
        <header className={styles.topbar}>
          <div className={styles.identity}>
            <div className={styles.avatar} aria-hidden="true">{(user?.name ?? 'U').charAt(0).toUpperCase()}</div>
            <div className={styles.identityText}>
              <div className={styles.identityName}>{user?.name ?? 'Trader'}</div>
              <div className={styles.identitySub}>{user?.country ?? ''} · {main}</div>
            </div>
          </div>

          <div className={styles.searchWrap}>
            <span className={styles.searchIcon}><IconSearch size={15} /></span>
            <input
              className={styles.search}
              placeholder="Search a currency"
              value={search}
              onChange={e => setSearch(e.target.value)}
              aria-label="Search currencies"
            />
            {search && (
              <button className={styles.searchClear} onClick={() => setSearch('')} aria-label="Clear search">
                <IconClose size={13} />
              </button>
            )}
            {searchHits.length > 0 && (
              <ul className={styles.searchResults}>
                {searchHits.map(r => (
                  <li key={r.code}>
                    <button
                      className={styles.searchResult}
                      onClick={() => { openChart(r.code === 'DZD' ? 'EUR' : r.code, r.code === 'DZD' ? 'DZD' : main); setSearch(''); }}
                    >
                      <span className={styles.searchCode}>{r.code}</span>
                      <span className={styles.searchName}>{r.name}</span>
                      <span className={styles.searchRate}>{fmtRate(r.dzd)} DA</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={styles.topActions}>
            <button className={styles.topBtn} onClick={() => seedTrade(main)}>
              <IconSwap size={15} /> <span className={styles.topBtnLabel}>Exchange</span>
            </button>
            <button className={styles.topIconBtn} onClick={() => setNotifOpen(true)} aria-label="Notifications">
              <IconBell size={17} />
              {notifications.length > 0 && <span className={styles.badge}>{Math.min(notifications.length, 9)}</span>}
            </button>
            {/* The sidebar rail carries sign-out on desktop, but it is hidden on a phone,
                which otherwise leaves no way out of the session. */}
            <button className={styles.topIconBtnMobile} onClick={handleLogout} aria-label="Sign out">
              <IconLogout size={17} />
            </button>
          </div>
        </header>

        {market.error && (
          <div className={styles.banner} role="status">
            <IconAlert size={14} /> {market.error}
          </div>
        )}

        <main className={styles.content}>
          {view === 'exchange' && (
            <div className={styles.twoCol}>
              <div className={styles.colLeft}>
                <VirtualCard
                  holder={user?.name ?? 'Trader'}
                  country={user?.country ?? ''}
                  currency={main}
                  balance={mainWallet?.balance ?? 0}
                  dzdValue={mainWallet?.dzd_value ?? 0}
                />
                <section className={styles.card}>
                  <h2 className={styles.cardTitle}>Exchange</h2>
                  <TradePanel
                    wallets={market.wallets}
                    token={token}
                    mainCurrency={main}
                    initialFrom={tradeSeed.from}
                    initialTo={tradeSeed.to}
                    initialAmount={tradeSeed.amount}
                    onTraded={market.refresh}
                  />
                </section>

                <ConverterPanel
                  prices={market.prices}
                  mainCurrency={main}
                  onTrade={(f, t) => seedTrade(f, t)}
                />
              </div>

              <div className={styles.colRight}>
                <WalletGrid
                  wallets={market.wallets}
                  totals={market.totals}
                  mainCurrency={main}
                  ready={market.ready}
                  onSell={code => seedTrade(code)}
                  onChart={code => openChart(code === 'DZD' ? 'EUR' : code, code === 'DZD' ? 'DZD' : main)}
                />
                <MoversCard
                  quotes={market.quotes}
                  ready={market.ready}
                  onPick={(base, quote) => openChart(base, quote)}
                />
                <AlertsPanel
                  alerts={alerts}
                  rateOf={rateOf}
                  onAdd={addAlert}
                  onRemove={removeAlert}
                />
              </div>
            </div>
          )}

          {view === 'markets' && (
            <div className={styles.twoCol}>
              <div className={styles.colLeft}>
                <section className={styles.card}>
                  <div className={styles.chartHead}>
                    <div className={styles.pairPickers}>
                      <CurrencyPicker id="chart-base" label="Base currency" value={chartBase} onChange={setChartBase} exclude={chartQuote} />
                      <span className={styles.pairSlash}>/</span>
                      <CurrencyPicker id="chart-quote" label="Quote currency" value={chartQuote} onChange={setChartQuote} exclude={chartBase} />
                    </div>
                    <div className={styles.tfGroup} role="group" aria-label="Candle timeframe">
                      {TIMEFRAMES.map(tf => (
                        <button
                          key={tf.id}
                          className={`${styles.tfBtn} ${timeframe === tf.id ? styles.tfBtnActive : ''}`}
                          onClick={() => setTimeframe(tf.id)}
                          aria-pressed={timeframe === tf.id}
                        >
                          {tf.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {chartLoading
                    ? <div className={styles.placeholder}>Loading {chartBase}/{chartQuote}</div>
                    : <CandleChart candles={candles} pair={`${chartBase}/${chartQuote}`} timeframe={timeframe} />}

                  <button className={styles.inlineCta} onClick={() => seedTrade(chartQuote, chartBase)}>
                    <IconSwap size={14} /> Trade {chartQuote} into {chartBase}
                  </button>
                </section>

                {!chartLoading && (
                  <PairStats
                    base={chartBase}
                    quote={chartQuote}
                    candles={candles}
                    quoteData={market.quotes.find(q => q.base === chartBase && q.quote === chartQuote)}
                    timeframe={timeframe}
                    onTrade={() => seedTrade(chartQuote, chartBase)}
                  />
                )}
              </div>

              <div className={styles.colRight}>
                <RateTable
                  rates={market.rates}
                  mainCurrency={main}
                  ready={market.ready}
                  onPick={code => openChart(code === 'DZD' ? 'EUR' : code, code === 'DZD' ? 'DZD' : chartQuote)}
                />
                <PremiumBoard
                  rates={market.rates}
                  mainCurrency={main}
                  onPick={code => openChart(code, 'DZD')}
                />
              </div>
            </div>
          )}

          {view === 'activity' && (
            <ActivityView
              trades={market.trades}
              quotes={market.quotes}
              wallets={market.wallets}
              totalUsd={market.totals.usd}
              weeklyUsed={market.weeklyUsed}
              weeklyLimit={market.weeklyLimit}
              ready={market.ready}
              onChart={openChart}
            />
          )}

          {view === 'desk' && (
            <div className={styles.deskLayout}>
              <section className={`${styles.card} ${styles.deskCard}`}>
                <h2 className={styles.cardTitle}>Market desk</h2>
                <MarketDesk
                  token={token}
                  mainCurrency={main}
                  pendingPrompt={deskPrompt}
                  onPromptConsumed={() => setDeskPrompt(null)}
                  onAction={action => {
                    if (action.type === 'chart' && action.from && action.to) openChart(action.from, action.to);
                    else seedTrade(action.from, action.to, action.amount);
                  }}
                />
              </section>
              <DeskRail
                wallets={market.wallets}
                rates={market.rates}
                totalUsd={market.totals.usd}
                mainCurrency={main}
                onAsk={q => setDeskPrompt(q)}
              />
            </div>
          )}
        </main>

        <nav className={styles.mobileNav} aria-label="Sections">
          {NAV.map(({ id, label, Icon }) => (
            <button
              key={id}
              className={`${styles.mobileBtn} ${view === id ? styles.mobileBtnActive : ''}`}
              onClick={() => setView(id)}
              aria-current={view === id ? 'page' : undefined}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>

      {notifOpen && (
        <div className={styles.backdrop} onClick={() => setNotifOpen(false)}>
          <div className={styles.panel} onClick={e => e.stopPropagation()} role="dialog" aria-label="Notifications">
            <div className={styles.panelHead}>
              <button className={styles.panelBack} onClick={() => setNotifOpen(false)} aria-label="Back">
                <IconArrowLeft size={15} />
              </button>
              <h2>Notifications</h2>
              <button className={styles.panelClose} onClick={() => setNotifOpen(false)} aria-label="Close">
                <IconClose size={15} />
              </button>
            </div>
            <div className={styles.panelBody}>
              {notifications.length === 0 && (
                <p className={styles.panelEmpty}>Nothing yet. Your fills and rate alerts will appear here.</p>
              )}
              {notifications.map((n, i) => (
                <div key={i} className={styles.notif}>
                  <span className={styles.notifDot} aria-hidden="true" />
                  <div className={styles.notifText}>
                    <div className={styles.notifTitle}>{n.title}</div>
                    <div className={styles.notifDetail}>{n.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

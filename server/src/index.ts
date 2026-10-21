/**
 * Zizz — Express server entry point.
 * MongoDB-backed API: auth, wallets, trades, parallel-market prices, SSE stream, market desk.
 */
import express, { type Request, type Response } from 'express';
import { connectDB, dbStatus, usingMemoryStore, users, wallets, trades, weeklyUsage } from './db.ts';
import { hashPassword, verifyPassword, signToken, requireAuth, type AuthedRequest } from './auth.ts';
import { startMarket, stopMarket, midRate, quotes, quoteFor, addClient, snapshotPrices, pairCandles, usdPrice } from './market.ts';
import {
  isCurrency, CURRENCIES, CURRENCY_META, CHART_PAIRS, MAJOR_CURRENCIES, TIMEFRAMES,
  WEEKLY_LIMIT_USD, SPREAD, DZD_PER_USD_PARALLEL, RATES_AS_OF,
  roundToCurrency, parallelPremiumPct, type Currency,
} from './config.ts';
import { ObjectId } from 'mongodb';
import { resumeSieveJobs, stopSieveJobs } from './sieve.ts';
import { COUNTRIES, findCountry, isValidCountry, getStartingBalanceInCurrency } from './countries.ts';
import { ask, type AssistantContext } from './assistant.ts';

const PORT = Number(process.env.PORT ?? 4000);

const app = express();
app.use(express.json());

/* ── CORS ── */
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') { res.sendStatus(204); return; }
  next();
});

/**
 * Settle the database connection before any handler touches a collection.
 *
 * On a serverless platform a request can arrive while the initial connect is still in
 * flight. Without this the accessors fall through to the in-memory store and the request
 * reads or writes data that the next invocation will not see.
 */
app.use('/api', async (req: Request, res: Response, next): Promise<void> => {
  // /api/health is the endpoint you reach for when the database is down, so it must answer
  // with the diagnosis rather than be refused by this gate.
  if (req.path === '/health') { next(); return; }
  try {
    await connectDB();
    next();
  } catch (err) {
    res.status(503).json({
      error: 'database_unavailable',
      message: 'The exchange cannot reach its database right now. Nothing was changed.',
    });
    void err;
  }
});

/* ================================================================== */
/* Reference data                                                      */
/* ================================================================== */

/** GET /api/countries */
app.get('/api/countries', (_req: Request, res: Response): void => {
  res.json({ countries: COUNTRIES });
});

/** GET /api/currencies — the full table plus the pairs we chart. */
app.get('/api/currencies', (_req: Request, res: Response): void => {
  res.json({
    currencies: Object.values(CURRENCY_META),
    majors: MAJOR_CURRENCIES,
    pairs: CHART_PAIRS,
    spread: SPREAD,
    dzdPerUsd: DZD_PER_USD_PARALLEL,
    ratesAsOf: RATES_AS_OF,
  });
});

/**
 * GET /api/rates — the parallel rate card: street DZD per unit, live mid, and the
 * premium over the official bank rate wherever the two diverge.
 */
app.get('/api/rates', (_req: Request, res: Response): void => {
  const rates = CURRENCIES.map(code => {
    const meta = CURRENCY_META[code];
    return {
      code,
      name: meta.name,
      symbol: meta.symbol,
      decimals: meta.decimals,
      dzd: midRate(code, 'DZD'),
      usd: usdPrice(code),
      parallel: meta.parallel,
      officialUnitsPerUsd: meta.officialUnitsPerUsd ?? null,
      premiumPct: parallelPremiumPct(code),
    };
  });
  res.json({ rates, ratesAsOf: RATES_AS_OF, dzdPerUsd: DZD_PER_USD_PARALLEL });
});

/* ================================================================== */
/* Auth                                                                */
/* ================================================================== */

/** Wallets every account opens with: the home currency plus the hard-currency sub-wallets. */
function walletSetFor(mainCurrency: Currency): Currency[] {
  return [...new Set<Currency>([mainCurrency, ...MAJOR_CURRENCIES])];
}

function publicUser(doc: { _id?: ObjectId; email: string; name: string; country?: string; main_currency?: string }) {
  const country = findCountry(doc.country ?? 'Algeria') ?? COUNTRIES[0];
  const currency = doc.main_currency ?? country.currency;
  const meta = CURRENCY_META[currency];
  return {
    id: doc._id!.toString(),
    email: doc.email,
    name: doc.name,
    country: doc.country ?? country.name,
    country_code: country.code,
    main_currency: currency,
    symbol: meta?.symbol ?? currency,
    currency_name: meta?.name ?? currency,
    decimals: meta?.decimals ?? 2,
  };
}

/** POST /api/auth/register */
app.post('/api/auth/register', async (req: Request, res: Response): Promise<void> => {
  const { name, email, password, country: reqCountry } = req.body ?? {};
  if (!name || !email || !password) {
    res.status(400).json({ error: 'missing_fields', message: 'Name, email and password are all required.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'password_too_short', message: 'Password must be at least 8 characters.' });
    return;
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email).trim())) {
    res.status(400).json({ error: 'invalid_email', message: 'That email address is not valid.' });
    return;
  }

  const chosenCountry = reqCountry ? String(reqCountry).trim() : 'Algeria';
  if (!isValidCountry(chosenCountry)) {
    res.status(400).json({ error: 'invalid_country', message: 'That country is not available on Zizz.' });
    return;
  }

  const countryInfo = findCountry(chosenCountry)!;
  const mainCurrency = countryInfo.currency;
  const initialBalance = getStartingBalanceInCurrency(mainCurrency);
  const normalisedEmail = String(email).toLowerCase().trim();

  const existing = await users().findOne({ email: normalisedEmail });
  if (existing) {
    res.status(409).json({ error: 'email_taken', message: 'An account with this email already exists.' });
    return;
  }

  const { hash, salt } = hashPassword(password);
  const result = await users().insertOne({
    email: normalisedEmail,
    name: String(name).trim(),
    country: countryInfo.name,
    main_currency: mainCurrency,
    pass_hash: hash,
    pass_salt: salt,
    created_at: Date.now(),
  });
  const userId = result.insertedId.toString();

  // The home wallet carries the starting credit; the hard-currency wallets open empty.
  await wallets().insertMany(
    walletSetFor(mainCurrency).map(currency => ({
      user_id: userId,
      currency,
      balance: currency === mainCurrency ? initialBalance : 0,
    })),
  );

  res.status(201).json({
    token: signToken(userId),
    user: { ...publicUser({ _id: result.insertedId, email: normalisedEmail, name: String(name).trim(), country: countryInfo.name, main_currency: mainCurrency }), initial_balance: initialBalance },
  });
});

/** POST /api/auth/login */
app.post('/api/auth/login', async (req: Request, res: Response): Promise<void> => {
  const { email, password } = req.body ?? {};
  if (!email || !password) {
    res.status(400).json({ error: 'missing_fields', message: 'Email and password are required.' });
    return;
  }

  const user = await users().findOne({ email: String(email).toLowerCase().trim() });
  if (!user || !verifyPassword(password, user.pass_salt, user.pass_hash)) {
    res.status(401).json({ error: 'invalid_credentials', message: 'Invalid email or password.' });
    return;
  }
  res.json({ token: signToken(user._id!.toString()), user: publicUser(user) });
});

/** GET /api/me */
app.get('/api/me', requireAuth as express.RequestHandler, async (req: Request, res: Response): Promise<void> => {
  res.json({ user: publicUser((req as AuthedRequest).user) });
});

/* ================================================================== */
/* Wallets                                                             */
/* ================================================================== */

/** GET /api/wallets — balances enriched with live valuation. */
app.get('/api/wallets', requireAuth as express.RequestHandler, async (req: Request, res: Response): Promise<void> => {
  const u = (req as AuthedRequest).user;
  const main = (u.main_currency ?? 'DZD') as Currency;
  const rows = await wallets().find({ user_id: u._id!.toString() }).toArray();

  let totalUsd = 0;
  const enriched = rows
    .filter(w => isCurrency(w.currency))
    .map(w => {
      const usd = w.balance * usdPrice(w.currency);
      totalUsd += usd;
      const meta = CURRENCY_META[w.currency];
      return {
        currency: w.currency,
        balance: w.balance,
        name: meta.name,
        symbol: meta.symbol,
        decimals: meta.decimals,
        usd_value: usd,
        main_value: w.balance * midRate(w.currency, main),
        dzd_value: w.balance * midRate(w.currency, 'DZD'),
        is_main: w.currency === main,
      };
    })
    .sort((a, b) => (b.is_main ? 1 : 0) - (a.is_main ? 1 : 0) || b.usd_value - a.usd_value);

  res.json({
    wallets: enriched,
    main_currency: main,
    total_usd: totalUsd,
    total_main: totalUsd / (usdPrice(main) || 1),
    total_dzd: totalUsd * DZD_PER_USD_PARALLEL,
  });
});

/* ================================================================== */
/* Trades                                                              */
/* ================================================================== */

/** GET /api/trades */
app.get('/api/trades', requireAuth as express.RequestHandler, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthedRequest).user._id!.toString();
  const limit = Math.min(Math.max(Number(req.query.limit ?? 25), 1), 100);
  const rows = await trades().find({ user_id: userId }).sort({ created_at: -1 }).limit(limit).toArray();
  const usage = await weeklyUsage().findOne({ user_id: userId, week_key: getWeekKey() });

  res.json({
    trades: rows.map(t => ({
      id: t._id!.toString(),
      from_currency: t.from_currency,
      to_currency: t.to_currency,
      from_amount: t.from_amount,
      to_amount: t.to_amount,
      rate: t.rate,
      usd_volume: t.usd_volume,
      created_at: t.created_at,
    })),
    weeklyUsed: usage?.usd_used ?? 0,
    weeklyLimit: WEEKLY_LIMIT_USD,
  });
});

/** GET /api/quote?from=EUR&to=DZD&amount=100 — priced preview before committing. */
app.get('/api/quote', (req: Request, res: Response): void => {
  const { from, to, amount } = req.query;
  if (!isCurrency(from as string) || !isCurrency(to as string)) {
    res.status(400).json({ error: 'invalid_currency', message: 'Both from and to must be supported currency codes.' });
    return;
  }
  const f = String(from).toUpperCase(), t = String(to).toUpperCase();
  if (f === t) { res.status(400).json({ error: 'same_currency', message: 'Pick two different currencies.' }); return; }

  const mid = midRate(f, t);
  const rate = mid * (1 - SPREAD);
  const amt = Number(amount);
  const q = quoteFor(f, t);
  res.json({
    from: f, to: t, mid, rate, spread: SPREAD,
    amount: Number.isFinite(amt) && amt > 0 ? amt : null,
    receive: Number.isFinite(amt) && amt > 0 ? roundToCurrency(amt * rate, t) : null,
    change24h: q?.change24h ?? 0,
    dayHigh: q?.dayHigh ?? mid,
    dayLow: q?.dayLow ?? mid,
  });
});

/** POST /api/trades */
app.post('/api/trades', requireAuth as express.RequestHandler, async (req: Request, res: Response): Promise<void> => {
  const u = (req as AuthedRequest).user;
  const { fromCurrency, toCurrency, fromAmount: rawAmount } = req.body ?? {};

  if (!isCurrency(fromCurrency) || !isCurrency(toCurrency)) {
    res.status(400).json({ error: 'invalid_currency', message: 'Both currencies must be supported codes.' }); return;
  }
  const from = String(fromCurrency).toUpperCase() as Currency;
  const to = String(toCurrency).toUpperCase() as Currency;
  if (from === to) {
    res.status(400).json({ error: 'same_currency', message: 'From and To must differ.' }); return;
  }
  const fromAmount = Number(rawAmount);
  if (!Number.isFinite(fromAmount) || fromAmount <= 0) {
    res.status(400).json({ error: 'invalid_amount', message: 'Amount must be a positive number.' }); return;
  }

  const userId = u._id!.toString();
  const fromWallet = await wallets().findOne({ user_id: userId, currency: from });
  if (!fromWallet || fromWallet.balance < fromAmount) {
    res.status(400).json({
      error: 'insufficient_funds',
      message: `Your ${from} wallet holds ${roundToCurrency(fromWallet?.balance ?? 0, from)}.`,
    });
    return;
  }

  const mid = midRate(from, to);
  if (!mid) { res.status(503).json({ error: 'no_price', message: 'No live price for that pair right now.' }); return; }
  const rate = mid * (1 - SPREAD);
  const toAmount = roundToCurrency(fromAmount * rate, to);

  // Notional in USD, used only for the weekly allowance.
  const usdVol = fromAmount * usdPrice(from);

  const weekKey = getWeekKey();
  const usage = await weeklyUsage().findOne({ user_id: userId, week_key: weekKey });
  const usedSoFar = usage?.usd_used ?? 0;
  if (usedSoFar + usdVol > WEEKLY_LIMIT_USD) {
    res.status(400).json({
      error: 'weekly_limit',
      message: `This trade is ${roundToCurrency(usdVol, 'USD')} USD of notional and you have ${roundToCurrency(WEEKLY_LIMIT_USD - usedSoFar, 'USD')} USD left this week.`,
    });
    return;
  }

  // Debit the source only if it still covers the amount, so concurrent trades cannot overdraw.
  const debited = await wallets().findOneAndUpdate(
    { user_id: userId, currency: from, balance: { $gte: fromAmount } },
    { $inc: { balance: -fromAmount } },
  );
  if (!debited) {
    res.status(409).json({ error: 'insufficient_funds', message: 'Balance changed while the trade was being placed. Try again.' });
    return;
  }

  // Credit the destination, opening the wallet if the user does not hold that currency yet.
  await wallets().findOneAndUpdate(
    { user_id: userId, currency: to },
    { $inc: { balance: toAmount } },
    { upsert: true },
  );

  const now = Date.now();
  const booked = await trades().insertOne({
    user_id: userId,
    from_currency: from, from_amount: fromAmount,
    to_currency: to, to_amount: toAmount,
    rate, usd_volume: usdVol, created_at: now,
  });

  await weeklyUsage().findOneAndUpdate(
    { user_id: userId, week_key: weekKey },
    { $inc: { usd_used: usdVol } },
    { upsert: true },
  );

  res.status(201).json({
    trade: {
      id: booked.insertedId.toString(),
      fromCurrency: from, toCurrency: to,
      fromAmount, toAmount, rate, mid,
      usdVolume: usdVol, created_at: now,
    },
    weeklyUsed: usedSoFar + usdVol,
    weeklyLimit: WEEKLY_LIMIT_USD,
  });
});

/* ================================================================== */
/* Market desk assistant                                               */
/* ================================================================== */

/** POST /api/assistant { message } */
app.post('/api/assistant', requireAuth as express.RequestHandler, async (req: Request, res: Response): Promise<void> => {
  const u = (req as AuthedRequest).user;
  const message = typeof req.body?.message === 'string' ? req.body.message : '';
  const userId = u._id!.toString();

  const [walletRows, usage, tradeCount] = await Promise.all([
    wallets().find({ user_id: userId }).toArray(),
    weeklyUsage().findOne({ user_id: userId, week_key: getWeekKey() }),
    trades().countDocuments({ user_id: userId }),
  ]);

  const ctx: AssistantContext = {
    name: u.name?.split(' ')[0] ?? 'there',
    country: u.country ?? 'Algeria',
    mainCurrency: (u.main_currency ?? 'DZD') as Currency,
    balances: Object.fromEntries(walletRows.map(w => [w.currency, w.balance])),
    weeklyUsedUsd: usage?.usd_used ?? 0,
    tradeCount,
  };

  res.json(ask(message, ctx));
});

/* ================================================================== */
/* Market data                                                         */
/* ================================================================== */

/** GET /api/quotes — the charted pairs, or an explicit pair via ?base=&quote= */
app.get('/api/quotes', (req: Request, res: Response): void => {
  const { base, quote } = req.query;
  if (base && quote) {
    if (!isCurrency(base as string) || !isCurrency(quote as string)) {
      res.status(400).json({ error: 'invalid_pair' }); return;
    }
    const q = quoteFor(String(base).toUpperCase(), String(quote).toUpperCase());
    res.json({ quotes: q ? [q] : [] });
    return;
  }
  res.json({ quotes: quotes() });
});

/** GET /api/candles?base=EUR&quote=DZD&tf=1h&limit=100 */
app.get('/api/candles', (req: Request, res: Response): void => {
  const { base, quote, tf, limit } = req.query;
  if (!isCurrency(base as string) || !isCurrency(quote as string)) {
    res.status(400).json({ error: 'invalid_pair', message: 'base and quote must be supported currency codes.' }); return;
  }
  if (!TIMEFRAMES.includes(tf as never)) {
    res.status(400).json({ error: 'invalid_tf', message: `tf must be one of ${TIMEFRAMES.join(', ')}.` }); return;
  }
  const n = Math.min(Math.max(Number(limit ?? 120), 2), 500);
  res.json({
    candles: pairCandles(String(base).toUpperCase(), String(quote).toUpperCase(), tf as never, n),
  });
});

/** GET /api/prices — snapshot of every USD leg. */
app.get('/api/prices', (_req: Request, res: Response): void => {
  res.json({ prices: snapshotPrices() });
});

/** GET /api/prices/stream — Server-Sent Events */
app.get('/api/prices/stream', (req: Request, res: Response): void => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive',
  });
  res.write(':ok\n\n');
  const remove = addClient(res);
  req.on('close', remove);
});

/**
 * GET /api/health
 *
 * Always answers, even with no database, because this is where you look to find out why.
 * `db.error` and `db.hint` name the thing to change in Atlas or the environment.
 */
app.get('/api/health', async (_req: Request, res: Response): Promise<void> => {
  // Attempt a connection so a cold instance reports the real state, not "not tried yet".
  try { await connectDB(); } catch { /* reported via dbStatus() below */ }

  const db = dbStatus();
  const durable = db.durable;
  res.status(durable ? 200 : 503).json({
    ok: durable,
    db,
    // Loud enough to notice in a deploy log or a smoke test.
    warning: usingMemoryStore()
      ? 'Running on a non-durable in-memory store. Accounts are lost when the process stops.'
      : undefined,
    currencies: CURRENCIES.length,
    countries: COUNTRIES.length,
    ratesAsOf: RATES_AS_OF,
  });
});

/* ================================================================== */
/* Helpers                                                             */
/* ================================================================== */

/** ISO-8601 week key, so the allowance resets on Monday everywhere. */
function getWeekKey(d = new Date()): string {
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = (target.getUTCDay() + 6) % 7; // Monday = 0
  target.setUTCDate(target.getUTCDate() - dayNum + 3); // nearest Thursday
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNum + 3);
  const week = 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/* ================================================================== */
/* Startup / shutdown                                                  */
/* ================================================================== */

async function main() {
  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    const server = app.listen(PORT, () => {
      console.log(`[zizz] Server listening on http://localhost:${PORT}`);
    });
    for (const sig of ['SIGINT', 'SIGTERM']) {
      process.on(sig, () => {
        console.log('[zizz] Shutting down.');
        server.close();
        stopMarket();
        stopSieveJobs();
        process.exit(0);
      });
    }
  }

  // Settle the database first and let a production failure propagate: the catch on
  // main() exits the process. Swallowing it here is what let the API come up on a
  // throwaway store and lose every account on the next restart.
  await connectDB();
  startMarket();
  resumeSieveJobs();
}

if (process.env.VERCEL) connectDB().catch(console.error);

main().catch(err => {
  console.error('[zizz] Fatal startup error:', err instanceof Error ? err.message : err);
  // On a serverless platform there is no process to keep alive; the per-request
  // gate answers 503 instead, which is the honest response when the data is gone.
  if (!process.env.VERCEL) process.exit(1);
});

export default app;

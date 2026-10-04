/**
 * Zizz — Express server entry point.
 * MongoDB-backed API: auth, wallets, trades, market prices, SSE stream.
 */
import express, { type Request, type Response } from 'express';
import { connectDB, users, wallets, trades, weeklyUsage, candles } from './db.ts';
import { hashPassword, verifyPassword, signToken, requireAuth, type AuthedRequest } from './auth.ts';
import { startMarket, stopMarket, midRate, quotes, addClient, snapshotPrices, pairCandles } from './market.ts';
import { isCurrency, CURRENCIES, CURRENCY_META, CHART_PAIRS, TIMEFRAMES, WEEKLY_LIMIT_USD, STARTING_DZD, SPREAD } from './config.ts';
import { ObjectId } from 'mongodb';
import { resumeSieveJobs, stopSieveJobs } from './sieve.ts';

const PORT = Number(process.env.PORT ?? 4000);

const app = express();
app.use(express.json());

/* ── CORS ── */
app.use((_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  if (_req.method === 'OPTIONS') { res.sendStatus(204); return; }
  next();
});

/* ================================================================== */
/* Auth                                                                */
/* ================================================================== */

/** POST /api/auth/register */
app.post('/api/auth/register', async (req: Request, res: Response): Promise<void> => {
  const { name, email, password } = req.body ?? {};
  if (!name || !email || !password) { res.status(400).json({ error: 'missing_fields', message: 'name, email, and password are required.' }); return; }
  if (typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'password_too_short', message: 'Password must be at least 8 characters.' }); return;
  }
  const existing = await users().findOne({ email: email.toLowerCase().trim() });
  if (existing) { res.status(409).json({ error: 'email_taken', message: 'An account with this email already exists.' }); return; }

  const { hash, salt } = hashPassword(password);
  const now = Date.now();
  const result = await users().insertOne({
    email: email.toLowerCase().trim(),
    name: name.trim(),
    pass_hash: hash,
    pass_salt: salt,
    created_at: now,
  });
  const userId = result.insertedId.toString();

  // Seed wallets
  const walletDocs = CURRENCIES.map(cur => ({
    user_id: userId,
    currency: cur,
    balance: cur === 'DZD' ? STARTING_DZD : 0,
  }));
  await wallets().insertMany(walletDocs);

  const token = signToken(userId);
  res.status(201).json({ token, user: { id: userId, email: email.toLowerCase().trim(), name: name.trim() } });
});

/** POST /api/auth/login */
app.post('/api/auth/login', async (req: Request, res: Response): Promise<void> => {
  const { email, password } = req.body ?? {};
  if (!email || !password) { res.status(400).json({ error: 'missing_fields', message: 'email and password are required.' }); return; }

  const user = await users().findOne({ email: email.toLowerCase().trim() });
  if (!user || !verifyPassword(password, user.pass_salt, user.pass_hash)) {
    res.status(401).json({ error: 'invalid_credentials', message: 'Invalid email or password.' }); return;
  }
  const token = signToken(user._id!.toString());
  res.json({ token, user: { id: user._id!.toString(), email: user.email, name: user.name } });
});

/** GET /api/me */
app.get('/api/me', requireAuth as express.RequestHandler, async (req: Request, res: Response): Promise<void> => {
  const u = (req as AuthedRequest).user;
  res.json({ user: { id: u._id!.toString(), email: u.email, name: u.name } });
});

/* ================================================================== */
/* Wallets                                                             */
/* ================================================================== */

/** GET /api/wallets */
app.get('/api/wallets', requireAuth as express.RequestHandler, async (req: Request, res: Response): Promise<void> => {
  const u = (req as AuthedRequest).user;
  const ws = await wallets().find({ user_id: u._id!.toString() }).toArray();
  res.json({ wallets: ws.map(w => ({ currency: w.currency, balance: w.balance })) });
});

/* ================================================================== */
/* Trades                                                              */
/* ================================================================== */

/** GET /api/trades */
app.get('/api/trades', requireAuth as express.RequestHandler, async (req: Request, res: Response): Promise<void> => {
  const u = (req as AuthedRequest).user;
  const limit = Math.min(Number(req.query.limit ?? 20), 100);
  const ts = await trades().find({ user_id: u._id!.toString() }).sort({ created_at: -1 }).limit(limit).toArray();
  const weekKey = getWeekKey();
  const usage = await weeklyUsage().findOne({ user_id: u._id!.toString(), week_key: weekKey });
  res.json({
    trades: ts.map(t => ({
      id: t._id!.toString(),
      from_currency: t.from_currency,
      to_currency: t.to_currency,
      from_amount: t.from_amount,
      to_amount: t.to_amount,
      rate: t.rate,
      created_at: t.created_at,
    })),
    weeklyUsed: usage?.usd_used ?? 0,
  });
});

/** POST /api/trades */
app.post('/api/trades', requireAuth as express.RequestHandler, async (req: Request, res: Response): Promise<void> => {
  const u = (req as AuthedRequest).user;
  const { fromCurrency, toCurrency, fromAmount: rawAmount } = req.body ?? {};

  if (!isCurrency(fromCurrency) || !isCurrency(toCurrency)) {
    res.status(400).json({ error: 'invalid_currency', message: 'Invalid currency code.' }); return;
  }
  if (fromCurrency === toCurrency) {
    res.status(400).json({ error: 'same_currency', message: 'From and To currencies must differ.' }); return;
  }
  const fromAmount = Number(rawAmount);
  if (!Number.isFinite(fromAmount) || fromAmount <= 0) {
    res.status(400).json({ error: 'invalid_amount', message: 'Amount must be a positive number.' }); return;
  }

  const userId = u._id!.toString();
  const fromWallet = await wallets().findOne({ user_id: userId, currency: fromCurrency });
  if (!fromWallet || fromWallet.balance < fromAmount) {
    res.status(400).json({ error: 'insufficient_funds', message: 'Insufficient balance.' }); return;
  }

  const midRateVal = midRate(fromCurrency, toCurrency);
  const rate       = midRateVal * (fromCurrency === 'DZD' ? 1 + SPREAD : 1 - SPREAD);
  const toAmount   = fromAmount * rate;

  // USD notional for limit tracking
  const usdVol = fromCurrency === 'USD'
    ? fromAmount
    : fromCurrency === 'DZD'
      ? fromAmount / midRate('DZD', 'USD')
      : fromAmount * midRate(fromCurrency, 'USD');

  const weekKey = getWeekKey();
  const usage = await weeklyUsage().findOne({ user_id: userId, week_key: weekKey });
  const usedSoFar = usage?.usd_used ?? 0;
  if (usedSoFar + usdVol > WEEKLY_LIMIT_USD) {
    res.status(400).json({ error: 'weekly_limit', message: `Weekly exchange limit of $${WEEKLY_LIMIT_USD} reached.` }); return;
  }

  const now = Date.now();

  // Atomic balance update — debit source
  const debitResult = await wallets().findOneAndUpdate(
    { user_id: userId, currency: fromCurrency, balance: { $gte: fromAmount } },
    { $inc: { balance: -fromAmount } },
  );
  if (!debitResult) {
    res.status(400).json({ error: 'insufficient_funds', message: 'Insufficient balance (race condition).' }); return;
  }

  // Credit destination
  await wallets().findOneAndUpdate(
    { user_id: userId, currency: toCurrency },
    { $inc: { balance: toAmount } },
  );

  // Record trade
  const tradeResult = await trades().insertOne({
    user_id: userId,
    from_currency: fromCurrency,
    from_amount: fromAmount,
    to_currency: toCurrency,
    to_amount: toAmount,
    rate,
    usd_volume: usdVol,
    created_at: now,
  });

  // Update weekly usage
  await weeklyUsage().findOneAndUpdate(
    { user_id: userId, week_key: weekKey },
    { $inc: { usd_used: usdVol } },
    { upsert: true },
  );

  res.status(201).json({
    trade: { id: tradeResult.insertedId.toString(), fromCurrency, toCurrency, fromAmount, toAmount, rate, created_at: now },
  });
});

/* ================================================================== */
/* Market data                                                         */
/* ================================================================== */

/** GET /api/quotes */
app.get('/api/quotes', (_req: Request, res: Response): void => {
  res.json({ quotes: quotes() });
});

/** GET /api/candles?base=EUR&quote=USD&tf=1h&limit=100 */
app.get('/api/candles', (req: Request, res: Response): void => {
  const { base, quote, tf, limit } = req.query;
  if (!isCurrency(base as string) || !isCurrency(quote as string)) {
    res.status(400).json({ error: 'invalid_pair' }); return;
  }
  if (!TIMEFRAMES.includes(tf as any)) {
    res.status(400).json({ error: 'invalid_tf', message: 'tf must be 1m, 1h, or 1d' }); return;
  }
  const n = Math.min(Number(limit ?? 100), 500);
  const c = pairCandles(base as any, quote as any, tf as any, n);
  res.json({ candles: c });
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

/** GET /api/currencies */
app.get('/api/currencies', (_req: Request, res: Response): void => {
  res.json({ currencies: Object.values(CURRENCY_META), pairs: CHART_PAIRS });
});

/** GET /api/prices — snapshot */
app.get('/api/prices', (_req: Request, res: Response): void => {
  res.json({ prices: snapshotPrices() });
});

/* ================================================================== */
/* Helpers                                                             */
/* ================================================================== */

function getWeekKey(): string {
  const d = new Date();
  const jan1 = new Date(d.getFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - jan1.getTime()) / 86400000 + jan1.getDay() + 1) / 7);
  return `${d.getFullYear()}-W${week}`;
}

/* ================================================================== */
/* Startup / shutdown                                                  */
/* ================================================================== */

async function main() {
  try {
    await connectDB();
  } catch (err) {
    console.error('[zizz] Failed to connect to DB, continuing in degraded mode:', err);
  }
  startMarket();
  resumeSieveJobs();

  // Only listen if not imported as a module (e.g., local dev)
  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    const server = app.listen(PORT, () => {
      console.log(`[zizz] Server listening on http://localhost:${PORT}`);
    });

    for (const sig of ['SIGINT', 'SIGTERM']) {
      process.on(sig, async () => {
        console.log(`[zizz] Shutting down…`);
        server.close();
        stopMarket();
        stopSieveJobs();
        process.exit(0);
      });
    }
  }
}

// Ensure the db connects for serverless too
if (process.env.VERCEL) {
  connectDB().catch(console.error);
}

main().catch(err => {
  console.error('[zizz] Fatal startup error:', err);
  if (!process.env.VERCEL) process.exit(1);
});

export default app;

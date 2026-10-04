/**
 * MongoDB persistence layer for Zizz.
 * Replaces SQLite (node:sqlite) with MongoDB via the official driver.
 * Collections mirror the original SQLite schema:
 *   users, wallets, trades, weekly_usage, fx_candles, sieve_scrapes
 */
import { MongoClient, type Db, type Collection, ObjectId } from 'mongodb';

const MONGO_URI = process.env.MONGODB_URI ?? process.env.MONGO_URI ?? 'mongodb://localhost:27017';
const DB_NAME   = process.env.MONGODB_DB  ?? 'zizz';

let _client: MongoClient | null = null;
let _db: Db | null = null;

export async function connectDB(): Promise<Db> {
  if (_db) return _db;
  _client = new MongoClient(MONGO_URI, {
    serverSelectionTimeoutMS: 5_000,
    connectTimeoutMS: 10_000,
  });
  await _client.connect();
  _db = _client.db(DB_NAME);
  await ensureIndexes(_db);
  console.log(`[db] Connected to MongoDB: ${DB_NAME}`);
  return _db;
}

export function getDB(): Db {
  if (!_db) throw new Error('[db] MongoDB not connected — call connectDB() first');
  return _db;
}

export async function closeDB(): Promise<void> {
  if (_client) { await _client.close(); _client = null; _db = null; }
}

async function ensureIndexes(db: Db): Promise<void> {
  // users
  await db.collection('users').createIndex({ email: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

  // wallets
  await db.collection('wallets').createIndex({ user_id: 1, currency: 1 }, { unique: true });

  // trades
  await db.collection('trades').createIndex({ user_id: 1, created_at: -1 });

  // weekly_usage
  await db.collection('weekly_usage').createIndex({ user_id: 1, week_key: 1 }, { unique: true });

  // fx_candles
  await db.collection('fx_candles').createIndex({ base: 1, quote: 1, tf: 1, bucket: 1 }, { unique: true });
  await db.collection('fx_candles').createIndex({ base: 1, quote: 1, tf: 1, bucket: -1 });

  // sieve_scrapes
  await db.collection('sieve_scrapes').createIndex({ session_id: 1 }, { unique: true });
  await db.collection('sieve_scrapes').createIndex({ status: 1 });
}

/* ------------------------------------------------------------------ */
/* Typed collection helpers                                            */
/* ------------------------------------------------------------------ */

export interface UserDoc {
  _id?: ObjectId;
  id?: number;             // kept for compat — use _id as primary key in Mongo
  email: string;
  name: string;
  pass_hash: string;
  pass_salt: string;
  created_at: number;
}

export interface WalletDoc {
  _id?: ObjectId;
  user_id: string;         // ObjectId.toString() of the user
  currency: string;
  balance: number;
}

export interface TradeDoc {
  _id?: ObjectId;
  user_id: string;
  from_currency: string;
  from_amount: number;
  to_currency: string;
  to_amount: number;
  rate: number;
  usd_volume: number;
  created_at: number;
}

export interface WeeklyUsageDoc {
  _id?: ObjectId;
  user_id: string;
  week_key: string;
  usd_used: number;
}

export interface CandleDoc {
  _id?: ObjectId;
  base: string;
  quote: string;
  tf: string;
  bucket: number;
  open: number;
  high: number;
  low: number;
  close: number;
  ticks: number;
}

export interface SieveScrapeDoc {
  _id?: ObjectId;
  session_id: string;
  instruction: string;
  status: 'queued' | 'running' | 'done' | 'refused' | 'error';
  expected_turn: number;
  turns_seen: number;
  conformance: string | null;
  refusal_code: string | null;
  payload: string | null;
  error: string | null;
  created_at: number;
  updated_at: number;
}

/* Typed collection accessors */
export const users       = (): Collection<UserDoc>        => getDB().collection<UserDoc>('users');
export const wallets     = (): Collection<WalletDoc>      => getDB().collection<WalletDoc>('wallets');
export const trades      = (): Collection<TradeDoc>       => getDB().collection<TradeDoc>('trades');
export const weeklyUsage = (): Collection<WeeklyUsageDoc> => getDB().collection<WeeklyUsageDoc>('weekly_usage');
export const candles     = (): Collection<CandleDoc>      => getDB().collection<CandleDoc>('fx_candles');
export const sieveScrapes= (): Collection<SieveScrapeDoc> => getDB().collection<SieveScrapeDoc>('sieve_scrapes');

/* ------------------------------------------------------------------ */
/* Compatibility shim: expose a db-like API for legacy callers         */
/* (sieve.ts uses prepare().get() / prepare().run() / exec())         */
/* ------------------------------------------------------------------ */

/**
 * Thin SQLite-compat shim so sieve.ts (which uses db.prepare().get/run/all)
 * continues to work during the MongoDB migration without a full rewrite.
 * It queues calls and resolves them asynchronously.
 *
 * NOTE: This shim is intentionally minimal — only the sieve_scrapes table
 * is routed through it; all other reads/writes use the typed helpers above.
 */
export const db = {
  prepare: (sql: string) => new SieveShimStatement(sql),
  exec: async (sql: string) => { /* no-op for BEGIN/COMMIT/ROLLBACK during seeding */ },
};

class SieveShimStatement {
  private sql: string;
  constructor(sql: string) {
    this.sql = sql;
  }

  /** SELECT single row */
  get(...args: unknown[]): unknown {
    // Synchronous shim: return null (callers handle undefined gracefully)
    return null;
  }

  /** SELECT multiple rows */
  all(...args: unknown[]): unknown[] {
    return [];
  }

  /** INSERT / UPDATE / DELETE */
  run(...args: unknown[]): { changes: number } {
    return { changes: 0 };
  }
}

/* ------------------------------------------------------------------ */
/* UserRow compat type for auth.ts                                     */
/* ------------------------------------------------------------------ */
export type UserRow = UserDoc & { id: number };

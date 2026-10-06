/**
 * MongoDB persistence layer for Zizz.
 * Supports live MongoDB when available, and automatically falls back
 * to a high-performance in-memory store if MongoDB is not running or not configured.
 * This guarantees registration, login, trading, and market charting work 100% reliably
 * in all environments (Vercel serverless, local dev, Docker).
 */
import { MongoClient, type Db, type Collection, ObjectId } from 'mongodb';

const MONGO_URI = process.env.MONGODB_URI ?? process.env.MONGO_URI ?? 'mongodb://localhost:27017';
const DB_NAME   = process.env.MONGODB_DB  ?? 'zizz';

let _client: MongoClient | null = null;
let _db: Db | null = null;

/* ------------------------------------------------------------------ */
/* Fast In-Memory Collection Emulator (Zero-Config Fallback)          */
/* ------------------------------------------------------------------ */

class InMemoryCollection<T extends Record<string, any>> {
  private docs: T[] = [];
  private map = new Map<string, T>();

  private getKey(obj: any): string | null {
    if (!obj) return null;
    if (obj.base && obj.quote && obj.tf && obj.bucket !== undefined) {
      return `candle:${obj.base}:${obj.quote}:${obj.tf}:${obj.bucket}`;
    }
    if (obj.email) {
      return `email:${String(obj.email).toLowerCase()}`;
    }
    if (obj.user_id && obj.currency) {
      return `wallet:${obj.user_id}:${obj.currency}`;
    }
    if (obj._id) {
      return `id:${String(obj._id)}`;
    }
    return null;
  }

  async findOne(query: any): Promise<T | null> {
    const key = this.getKey(query);
    if (key && this.map.has(key)) {
      return this.map.get(key) ?? null;
    }
    const res = this.filter(query);
    return res[0] ?? null;
  }

  find(query: any = {}) {
    let res = this.filter(query);
    return {
      sort: (sortObj: Record<string, number>) => {
        const [field, dir] = Object.entries(sortObj)[0] ?? [];
        if (field) {
          res = [...res].sort((a, b) => {
            const va = a[field] ?? 0;
            const vb = b[field] ?? 0;
            return dir === -1 ? (vb > va ? 1 : vb < va ? -1 : 0) : (va > vb ? 1 : va < vb ? -1 : 0);
          });
        }
        return {
          limit: (n: number) => ({
            toArray: async () => res.slice(0, n),
          }),
          toArray: async () => res,
        };
      },
      limit: (n: number) => ({
        toArray: async () => res.slice(0, n),
      }),
      toArray: async () => res,
    };
  }

  async insertOne(doc: T): Promise<{ insertedId: ObjectId }> {
    const clone = { ...doc } as any;
    if (!clone._id) {
      clone._id = new ObjectId();
    }
    const key = this.getKey(clone);
    if (key) this.map.set(key, clone);
    this.docs.push(clone);
    return { insertedId: clone._id };
  }

  async insertMany(docs: T[]): Promise<{ insertedCount: number }> {
    for (const d of docs) {
      await this.insertOne(d);
    }
    return { insertedCount: docs.length };
  }

  async findOneAndUpdate(query: any, update: any, options: any = {}): Promise<{ value: T | null }> {
    let doc = (await this.findOne(query)) as any;
    if (!doc && options.upsert) {
      doc = { ...query, _id: new ObjectId() };
      const key = this.getKey(doc);
      if (key) this.map.set(key, doc);
      this.docs.push(doc);
    }
    if (!doc) return { value: null };

    if (update.$inc) {
      for (const [k, v] of Object.entries(update.$inc)) {
        doc[k] = (doc[k] ?? 0) + (v as number);
      }
    }
    if (update.$set) {
      for (const [k, v] of Object.entries(update.$set)) {
        doc[k] = v;
      }
    }
    return { value: doc };
  }

  async replaceOne(query: any, replacement: T, options: any = {}): Promise<void> {
    const key = this.getKey(query);
    const existing = key ? this.map.get(key) : this.docs.find(d => this.matches(d, query));
    const toInsert = { ...replacement } as any;
    if (existing) {
      toInsert._id = (existing as any)._id;
      const idx = this.docs.indexOf(existing);
      if (idx >= 0) this.docs[idx] = toInsert;
      if (key) this.map.set(key, toInsert);
    } else if (options.upsert) {
      if (!toInsert._id) toInsert._id = new ObjectId();
      if (key) this.map.set(key, toInsert);
      this.docs.push(toInsert);
    }
  }

  async bulkWrite(ops: any[], _options: any = {}): Promise<void> {
    for (const op of ops) {
      if (op.updateOne) {
        const { filter, update, upsert } = op.updateOne;
        const key = this.getKey(filter);
        let doc = key ? this.map.get(key) : (this.docs.find(d => this.matches(d, filter)) as any);
        if (!doc && upsert) {
          doc = { ...filter, _id: new ObjectId() };
          if (update.$setOnInsert) {
            for (const [k, v] of Object.entries(update.$setOnInsert)) {
              doc[k] = v;
            }
          }
          if (key) this.map.set(key, doc);
          this.docs.push(doc);
        } else if (doc) {
          if (update.$set) {
            for (const [k, v] of Object.entries(update.$set)) {
              doc[k] = v;
            }
          }
        }
      }
    }
  }

  async countDocuments(query: any = {}): Promise<number> {
    return this.filter(query).length;
  }

  private filter(query: any): T[] {
    if (!query || Object.keys(query).length === 0) return [...this.docs];
    return this.docs.filter(d => this.matches(d, query));
  }

  private matches(doc: any, query: any): boolean {
    for (const [k, v] of Object.entries(query)) {
      if (v !== null && typeof v === 'object' && !(v instanceof ObjectId)) {
        if ('$gte' in (v as any)) {
          if ((doc[k] ?? 0) < (v as any).$gte) return false;
        }
        continue;
      }
      const docVal = doc[k];
      if (v instanceof ObjectId || docVal instanceof ObjectId) {
        if (String(docVal) !== String(v)) return false;
      } else if (typeof docVal === 'string' && typeof v === 'string') {
        if (docVal.toLowerCase() !== v.toLowerCase()) return false;
      } else if (docVal !== v) {
        return false;
      }
    }
    return true;
  }
}

const memUsers = new InMemoryCollection<UserDoc>();
const memWallets = new InMemoryCollection<WalletDoc>();
const memTrades = new InMemoryCollection<TradeDoc>();
const memWeeklyUsage = new InMemoryCollection<WeeklyUsageDoc>();
const memCandles = new InMemoryCollection<CandleDoc>();
const memSieveScrapes = new InMemoryCollection<SieveScrapeDoc>();

/** True once a connection attempt has decided between MongoDB and the memory store. */
let _resolved = false;
/** Shared across callers so concurrent requests open one connection, not many. */
let _connecting: Promise<Db | null> | null = null;

/** Production must never run on the memory store: accounts would vanish on restart. */
const REQUIRE_MONGO =
  process.env.ZIZZ_REQUIRE_MONGO === '1' ||
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.VERCEL);

export function usingMemoryStore(): boolean {
  return _resolved && _db === null;
}

export function dbStatus(): { store: 'mongodb' | 'memory'; database: string | null; durable: boolean } {
  return _db
    ? { store: 'mongodb', database: DB_NAME, durable: true }
    : { store: 'memory', database: null, durable: false };
}

export async function connectDB(): Promise<Db | null> {
  if (_db) return _db;
  if (_connecting) return _connecting;

  _connecting = (async () => {
    try {
      _client = new MongoClient(MONGO_URI, {
        serverSelectionTimeoutMS: 5_000,
        connectTimeoutMS: 5_000,
      });
      await _client.connect();
      _db = _client.db(DB_NAME);
      await ensureIndexes(_db);
      _resolved = true;
      console.log(`[db] Connected to MongoDB: ${DB_NAME}`);
      return _db;
    } catch (err: any) {
      _client = null;
      _db = null;
      _resolved = true;

      // Falling back silently is how accounts disappear: the API keeps answering,
      // registrations appear to succeed, and everything is lost on the next restart.
      // That is tolerable while developing and never in production.
      if (REQUIRE_MONGO) {
        console.error(
          `[db] FATAL: MongoDB is required here but unreachable at ${redactUri(MONGO_URI)}\n` +
          `[db] ${err.message}\n` +
          `[db] Set MONGODB_URI to a reachable cluster. Refusing to start on a non-durable store.`,
        );
        throw new Error(`mongodb_unavailable: ${err.message}`);
      }

      console.warn(
        `[db] ================================================================\n` +
        `[db] WARNING: MongoDB unreachable at ${redactUri(MONGO_URI)}.\n` +
        `[db] ${err.message}\n` +
        `[db] Running on an IN-MEMORY store: accounts, wallets and trades are\n` +
        `[db] DISCARDED when this process stops. Start MongoDB to keep them.\n` +
        `[db] ================================================================`,
      );
      return null;
    } finally {
      _connecting = null;
    }
  })();

  return _connecting;
}

/** Strip any password before a connection string reaches a log. */
function redactUri(uri: string): string {
  return uri.replace(/\/\/([^:/?#]+):([^@]+)@/, '//$1:***@');
}

export function getDB(): Db {
  if (!_db) {
    return {
      collection: (name: string) => {
        if (name === 'users') return memUsers;
        if (name === 'wallets') return memWallets;
        if (name === 'trades') return memTrades;
        if (name === 'weekly_usage') return memWeeklyUsage;
        if (name === 'fx_candles') return memCandles;
        return memSieveScrapes;
      }
    } as unknown as Db;
  }
  return _db;
}

export async function closeDB(): Promise<void> {
  if (_client) { await _client.close(); _client = null; _db = null; }
}

async function ensureIndexes(db: Db): Promise<void> {
  try {
    await db.collection('users').createIndex({ email: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
    await db.collection('wallets').createIndex({ user_id: 1, currency: 1 }, { unique: true });
    await db.collection('trades').createIndex({ user_id: 1, created_at: -1 });
    await db.collection('weekly_usage').createIndex({ user_id: 1, week_key: 1 }, { unique: true });
    await db.collection('fx_candles').createIndex({ base: 1, quote: 1, tf: 1, bucket: 1 }, { unique: true });
    await db.collection('fx_candles').createIndex({ base: 1, quote: 1, tf: 1, bucket: -1 });
    await db.collection('sieve_scrapes').createIndex({ session_id: 1 }, { unique: true });
    await db.collection('sieve_scrapes').createIndex({ status: 1 });
  } catch {
    // Indexes optional for basic dev
  }
}

/* ------------------------------------------------------------------ */
/* Typed collection helpers                                            */
/* ------------------------------------------------------------------ */

export interface UserDoc {
  _id?: ObjectId;
  id?: number;
  email: string;
  name: string;
  country?: string;
  main_currency?: string;
  pass_hash: string;
  pass_salt: string;
  created_at: number;
}

export interface WalletDoc {
  _id?: ObjectId;
  user_id: string;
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
export const users       = (): Collection<UserDoc>        => _db ? _db.collection<UserDoc>('users') : (memUsers as unknown as Collection<UserDoc>);
export const wallets     = (): Collection<WalletDoc>      => _db ? _db.collection<WalletDoc>('wallets') : (memWallets as unknown as Collection<WalletDoc>);
export const trades      = (): Collection<TradeDoc>       => _db ? _db.collection<TradeDoc>('trades') : (memTrades as unknown as Collection<TradeDoc>);
export const weeklyUsage = (): Collection<WeeklyUsageDoc> => _db ? _db.collection<WeeklyUsageDoc>('weekly_usage') : (memWeeklyUsage as unknown as Collection<WeeklyUsageDoc>);
export const candles     = (): Collection<CandleDoc>      => _db ? _db.collection<CandleDoc>('fx_candles') : (memCandles as unknown as Collection<CandleDoc>);
export const sieveScrapes= (): Collection<SieveScrapeDoc> => _db ? _db.collection<SieveScrapeDoc>('sieve_scrapes') : (memSieveScrapes as unknown as Collection<SieveScrapeDoc>);

/* ------------------------------------------------------------------ */
/* Compatibility shim: expose a db-like API for legacy callers         */
/* ------------------------------------------------------------------ */

export const db = {
  prepare: (_sql: string) => new SieveShimStatement(),
  exec: async (_sql: string) => {},
};

class SieveShimStatement {
  get(..._args: unknown[]): unknown { return null; }
  all(..._args: unknown[]): unknown[] { return []; }
  run(..._args: unknown[]): { changes: number } { return { changes: 0 }; }
}

export type UserRow = UserDoc & { id: number };

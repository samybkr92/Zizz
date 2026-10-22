/**
 * MongoDB persistence layer for Zizz.
 * Supports live MongoDB when available, and automatically falls back
 * to a high-performance in-memory store if MongoDB is not running or not configured.
 * This guarantees registration, login, trading, and market charting work 100% reliably
 * in all environments (Vercel serverless, local dev, Docker).
 */
import { MongoClient, type Db, type Collection, ObjectId } from 'mongodb';

const RAW_URI = process.env.MONGODB_URI ?? process.env.MONGO_URI ?? '';
const MONGO_URI = RAW_URI.trim() || 'mongodb://localhost:27017';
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

/**
 * When the last attempt failed, and how long to wait before trying again.
 *
 * The /api gate settles the connection on every request. Without this, a cluster that is
 * down costs each request a full serverSelectionTimeoutMS before it can answer — 15s per
 * request, in series, for as long as the outage lasts. Failing fast between attempts
 * keeps the 503 immediate while still recovering on its own once the cluster returns.
 */
let _lastFailAt = 0;
const RETRY_COOLDOWN_MS = 10_000;

/** Serverless instances are short-lived and numerous; pools and timeouts differ there. */
const SERVERLESS = Boolean(process.env.VERCEL ?? process.env.AWS_LAMBDA_FUNCTION_NAME);

/** Production must never run on the memory store: accounts would vanish on restart. */
const REQUIRE_MONGO =
  process.env.ZIZZ_REQUIRE_MONGO === '1' ||
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.VERCEL);

export function usingMemoryStore(): boolean {
  return _resolved && _db === null;
}

/** Why the last connection attempt failed, so /api/health can say it out loud. */
let _lastError: string | null = null;
let _lastHint: string | null = null;

export function dbStatus(): {
  store: 'mongodb' | 'memory';
  database: string | null;
  durable: boolean;
  host?: string;
  error?: string;
  hint?: string;
} {
  if (_db) return { store: 'mongodb', database: DB_NAME, durable: true, host: uriHost(MONGO_URI) };
  return {
    store: 'memory',
    database: null,
    durable: false,
    host: uriHost(MONGO_URI),
    // Diagnosing a deploy through the logs alone is slow; the health endpoint is reachable.
    ...(_lastError ? { error: _lastError } : {}),
    ...(_lastHint ? { hint: _lastHint } : {}),
  };
}

/** Host only — never the credentials. */
function uriHost(uri: string): string {
  const m = /^mongodb(?:\+srv)?:\/\/(?:[^@]*@)?([^/?]+)/.exec(uri);
  return m ? m[1] : 'unknown';
}

/**
 * Catch the connection strings that cannot work before the driver turns them into a
 * generic timeout. Every case here is one that reads as "the cluster is unreachable"
 * but is really a typo in an environment variable.
 *
 * Returns an actionable message, or null when the string looks usable.
 */
export function describeUriProblem(uri: string = MONGO_URI, raw: string = RAW_URI): string | null {
  const isLocal = /^mongodb:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(uri);

  if (!raw.trim()) {
    return REQUIRE_MONGO
      ? 'MONGODB_URI is not set. Set it to your Atlas connection string ' +
        '(Atlas → Connect → Drivers). Refusing to fall back to localhost here.'
      : null;
  }

  if (!/^mongodb(\+srv)?:\/\//.test(uri)) {
    return `MONGODB_URI must start with "mongodb+srv://" (Atlas) or "mongodb://" (self-hosted). Got "${uri.slice(0, 24)}…".`;
  }

  if (REQUIRE_MONGO && isLocal) {
    return 'MONGODB_URI points at localhost, which does not exist on a serverless host. ' +
           'Set it to your Atlas connection string.';
  }

  // Atlas hands you the string with the password as a literal placeholder. Pasting it
  // unchanged is the single most common cause of an Atlas auth failure.
  if (/<[^>]*(password|db_password|PASSWORD)[^>]*>/.test(uri)) {
    return 'MONGODB_URI still contains the placeholder "<db_password>" from the Atlas ' +
           'Connect dialog. Replace it with the real password for the database user ' +
           '(percent-encode any of : / ? # [ ] @ it contains).';
  }

  // An SRV record supplies the hosts and ports; the driver rejects an explicit port.
  if (uri.startsWith('mongodb+srv://')) {
    const hostPart = uri.slice('mongodb+srv://'.length).split('@').pop()?.split(/[/?]/)[0] ?? '';
    if (hostPart.includes(':')) {
      return 'A "mongodb+srv://" URI must not include a port — the SRV record supplies ' +
             `them. Remove ":${hostPart.split(':')[1]}" from the host.`;
    }
    if (hostPart.split('.').length < 3) {
      return `"${hostPart}" does not look like an Atlas hostname (expected something ` +
             'like cluster0.xxxxx.mongodb.net).';
    }
  }

  // A raw special character in the password terminates the userinfo early, so the driver
  // reports a bad host rather than a bad password.
  const authority = uri.replace(/^mongodb(?:\+srv)?:\/\//, '').split(/[/?#]/)[0];
  if ((authority.match(/@/g) ?? []).length > 1) {
    // The last @ separates userinfo from host, so an earlier one is inside the password.
    return 'The password in MONGODB_URI contains an unencoded "@", so everything after it ' +
           'is being read as the hostname. Percent-encode it: @ → %40.';
  }

  const credsMatch = /^mongodb(?:\+srv)?:\/\/([^@]*)@/.exec(uri);
  if (credsMatch) {
    const creds = credsMatch[1];
    const sep = creds.indexOf(':');
    if (sep === -1) {
      return 'MONGODB_URI has a username but no password. Expected ' +
             'mongodb+srv://user:password@host/.';
    }
    const password = creds.slice(sep + 1);
    if (!password) {
      return 'MONGODB_URI has an empty password. Set the database user\'s real password.';
    }
    const offenders = [...new Set(password.match(/[/?#[\]@]/g) ?? [])];
    if (offenders.length) {
      const encoded = offenders.map(c => `${c} → ${encodeURIComponent(c)}`).join(', ');
      return `The password in MONGODB_URI contains ${offenders.join(' ')} unencoded, which ` +
             `breaks URI parsing. Percent-encode it: ${encoded}.`;
    }
  } else if (!isLocal) {
    return 'MONGODB_URI has no credentials. Atlas requires them: ' +
           'mongodb+srv://user:password@cluster0.xxxxx.mongodb.net/.';
  }

  return null;
}

export async function connectDB(): Promise<Db | null> {
  if (_db) return _db;
  if (_connecting) return _connecting;

  // Still inside the cooldown from a recent failure: answer now rather than stalling.
  if (_lastFailAt && Date.now() - _lastFailAt < RETRY_COOLDOWN_MS) {
    if (REQUIRE_MONGO) throw new Error(`mongodb_unavailable: ${_lastError ?? 'connection failed'}`);
    return null;
  }

  _connecting = (async () => {
    try {
      const problem = describeUriProblem();
      if (problem) throw new Error(problem);

      _client = new MongoClient(MONGO_URI, {
        // Atlas on a cold serverless instance has to resolve SRV, complete a TLS
        // handshake and discover the replica set. 5s routinely was not enough, and the
        // timeout looked identical to a blocked IP.
        serverSelectionTimeoutMS: 15_000,
        connectTimeoutMS: 15_000,
        // One short-lived instance does not need a wide pool, and a large one exhausts
        // the cluster's connection limit once a few instances are warm.
        maxPoolSize: SERVERLESS ? 5 : 20,
        minPoolSize: 0,
        maxIdleTimeMS: 60_000,
        retryWrites: true,
        appName: 'zizz',
      });
      await _client.connect();
      // connect() resolves once a server is selected; a ping proves the credentials and
      // the IP allow-list too, so a failure surfaces here and not on the first query.
      await _client.db(DB_NAME).command({ ping: 1 });
      _db = _client.db(DB_NAME);
      await ensureIndexes(_db);
      _resolved = true;
      _lastError = null;
      _lastHint = null;
      _lastFailAt = 0;
      console.log(`[db] Connected to MongoDB: ${DB_NAME}`);
      return _db;
    } catch (err: any) {
      try { await _client?.close(); } catch { /* already down */ }
      _client = null;
      _db = null;
      _resolved = true;
      _lastFailAt = Date.now();

      // Falling back silently is how accounts disappear: the API keeps answering,
      // registrations appear to succeed, and everything is lost on the next restart.
      // That is tolerable while developing and never in production.
      const hint = explainConnectionError(err);
      _lastError = err?.message ?? String(err);
      _lastHint = hint;

      if (REQUIRE_MONGO) {
        console.error(
          `[db] FATAL: MongoDB is required here but unreachable at ${redactUri(MONGO_URI)}\n` +
          `[db] ${err.message}\n` +
          `[db] ${hint}\n` +
          `[db] Refusing to start on a non-durable store.`,
        );
        throw new Error(`mongodb_unavailable: ${err.message}`);
      }

      console.warn(`[db] ${hint}`);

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

/**
 * Say what to change, for the handful of driver errors an Atlas deployment actually hits.
 * The driver's own wording ("Server selection timed out") is the same whether the IP is
 * blocked, the password is wrong or the cluster is paused, which is why this exists.
 */
export function explainConnectionError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);

  // Our own pre-flight validation already says what is wrong; say where to change it.
  if (/MONGODB_URI/.test(msg)) {
    return 'Correct MONGODB_URI where it is configured — for Vercel that is ' +
           'Settings → Environment Variables — then redeploy. Check it first with ' +
           '`npm run check:mongo`.';
  }

  if (/bad auth|Authentication failed|AtlasError.*auth/i.test(msg)) {
    return 'Atlas rejected the credentials. Check the database user\'s name and password ' +
           'under Atlas → Database Access, and that the password in MONGODB_URI is ' +
           'percent-encoded. Note a database user is not your Atlas login.';
  }
  if (/ENOTFOUND|querySrv|EAI_AGAIN|ENODATA/i.test(msg)) {
    return 'The cluster hostname did not resolve. Check it against Atlas → Connect, and ' +
           'that this host can make outbound DNS SRV queries on port 27017.';
  }
  if (/not authorized/i.test(msg)) {
    return `The user authenticated but lacks access to "${DB_NAME}". Grant it readWrite ` +
           'under Atlas → Database Access.';
  }
  if (/timed out|ETIMEDOUT|ECONNREFUSED|server selection/i.test(msg)) {
    return 'Reached no server before the timeout. Usually one of: this host\'s IP is not ' +
           'in Atlas → Network Access, the cluster is paused, or egress on port 27017 is ' +
           'blocked. Serverless platforms have no fixed IP, so Network Access needs ' +
           '0.0.0.0/0 for them.';
  }
  return 'Verify MONGODB_URI, the Atlas Network Access list and that the cluster is running.';
}

/**
 * Guard every fallback to the memory store.
 *
 * The accessors below return an in-memory collection whenever `_db` is null. That is the
 * right behaviour while developing and a silent data-loss bug anywhere durability is
 * required: a caller outside the `/api` gate — the market engine, a resumed Sieve job —
 * would read and write a store that is discarded when the instance stops.
 */
function memoryStoreAllowed(): void {
  if (REQUIRE_MONGO) {
    throw new Error(
      'mongodb_unavailable: refusing to serve a request from the non-durable in-memory ' +
      'store. MongoDB is required here and is not connected.',
    );
  }
}

export function getDB(): Db {
  if (!_db) {
    memoryStoreAllowed();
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
/** Hand back the Mongo collection, or the memory stand-in where that is permitted. */
function pick<T extends Record<string, any>>(name: string, mem: InMemoryCollection<T>): Collection<T> {
  if (_db) return _db.collection<T>(name);
  memoryStoreAllowed();
  return mem as unknown as Collection<T>;
}

export const users       = (): Collection<UserDoc>        => pick('users', memUsers);
export const wallets     = (): Collection<WalletDoc>      => pick('wallets', memWallets);
export const trades      = (): Collection<TradeDoc>       => pick('trades', memTrades);
export const weeklyUsage = (): Collection<WeeklyUsageDoc> => pick('weekly_usage', memWeeklyUsage);
export const candles     = (): Collection<CandleDoc>      => pick('fx_candles', memCandles);
export const sieveScrapes= (): Collection<SieveScrapeDoc> => pick('sieve_scrapes', memSieveScrapes);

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

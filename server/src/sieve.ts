/**
 * Sieve scrape API integration (https://scrape.usesieve.com).
 *
 * Conventions reused from the rest of the server:
 *  - secrets: `SIEVE_API_KEY` from the environment, falling back to a 0600 file
 *    under `server/data/` — the same pattern `auth.ts` uses for the JWT secret.
 *    The key is server-side only: never logged, never sent to the browser.
 *  - HTTP: the platform's global `fetch`, injectable at the boundary so tests can
 *    replay recorded responses; no second HTTP client.
 *  - background jobs: module-level timers with explicit start/stop, the same
 *    shape as the market engine's tick loop. Polling starts at 5s and backs off
 *    to 30s.
 *  - persistence: `node:sqlite` through `db.ts` (`sieve_scrapes` table). The
 *    session_id is written durably before any polling starts, so a crash
 *    resumes the existing run instead of creating a duplicate.
 *
 * The integration is inert when no key is configured: entry points throw
 * `not_configured` without touching the network and no timer ever starts.
 */
import { existsSync, mkdirSync, readFileSync, chmodSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SIEVE_BASE_URL,
  SIEVE_POLL_MAX_MS,
  SIEVE_POLL_MIN_MS,
} from "./config.ts";
import { db, type SieveScrapeDoc as SieveScrapeRow } from "./db.ts";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.MERIDIAN_DATA_DIR ?? join(here, "..", "data");
const keyFile = join(dataDir, "sieve.apikey");
const deviceFile = join(dataDir, "sieve.device.json");

/** POST /api/scrapes may not be retried after a timeout, so keep it generous. */
const POST_TIMEOUT_MS = 60_000;
const GET_TIMEOUT_MS = 60_000;
const FILE_TIMEOUT_MS = 120_000;
/** output_schema is capped by the API at 32KB. */
export const MAX_OUTPUT_SCHEMA_BYTES = 32 * 1024;

/* ------------------------------------------------------------------ */
/* Secret store                                                        */
/* ------------------------------------------------------------------ */

/** Env first (SIEVE_API_KEY), then the 0600 file written by the device login. */
export function loadSieveApiKey(): string | null {
  const fromEnv = process.env.SIEVE_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  if (existsSync(keyFile)) {
    const stored = readFileSync(keyFile, "utf8").trim();
    if (stored) return stored;
  }
  return null;
}

export function isSieveConfigured(): boolean {
  return loadSieveApiKey() !== null;
}

/** Used by the device login only. Never logged, never echoed back. */
export function storeSieveApiKey(apiKey: string): void {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(keyFile, `${apiKey.trim()}\n`, { mode: 0o600 });
  chmodSync(keyFile, 0o600);
}

export function sieveKeyFile(): string {
  return keyFile;
}

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

export type SieveErrorKind =
  | "not_configured"
  | "bad_request"
  | "unauthorized"
  | "payment_required"
  | "not_found"
  | "rate_limited"
  | "server"
  | "network"
  | "protocol";

export class SieveError extends Error {
  readonly kind: SieveErrorKind;
  readonly status?: number;
  readonly retryAfterMs?: number;

  constructor(kind: SieveErrorKind, message: string, opts: { status?: number; retryAfterMs?: number } = {}) {
    super(message);
    this.name = "SieveError";
    this.kind = kind;
    this.status = opts.status;
    this.retryAfterMs = opts.retryAfterMs;
  }
}

/** Map an HTTP failure to a SieveError. 400 → fix, never retry; 401 → bad key; 402 → credits; 429 → Retry-After; 5xx → safe to retry GETs. */
export function mapHttpError(status: number, retryAfterMs?: number | null, detail?: string): SieveError {
  const suffix = detail ? `: ${detail}` : "";
  if (status === 400) return new SieveError("bad_request", `sieve rejected the request (400)${suffix} — fix the request, do not retry`, { status });
  if (status === 401) return new SieveError("unauthorized", `sieve API key missing or revoked (401)${suffix} — re-run the device login`, { status });
  if (status === 402) return new SieveError("payment_required", `sieve account is out of credits (402)${suffix} — GET /api/me/credits shows plan, limit, used, remaining`, { status });
  if (status === 404) return new SieveError("not_found", `sieve resource not found or not yours (404)${suffix}`, { status });
  if (status === 429) return new SieveError("rate_limited", `sieve rate limited (429)${suffix} — wait for Retry-After`, { status, retryAfterMs: retryAfterMs ?? undefined });
  if (status >= 500) return new SieveError("server", `sieve server error (${status})${suffix} — safe to retry GETs, not POSTs that already timed out`, { status });
  return new SieveError("protocol", `unexpected sieve response (${status})${suffix}`, { status });
}

export function parseRetryAfter(header: string | null | undefined): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.min(seconds * 1000, 300_000);
}

async function readErrorDetail(res: Response): Promise<string | undefined> {
  try {
    const text = await res.text();
    if (!text) return undefined;
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const msg = parsed.error ?? parsed.message;
      if (typeof msg === "string" && msg) return msg.slice(0, 300);
    } catch {
      /* not JSON — fall through to the raw snippet */
    }
    return text.slice(0, 200);
  } catch {
    return undefined;
  }
}

/* ------------------------------------------------------------------ */
/* HTTP client                                                         */
/* ------------------------------------------------------------------ */

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface SieveClient {
  baseUrl: string;
  apiKey: string;
  fetchFn: FetchLike;
}

export interface ClientOverrides {
  baseUrl?: string;
  apiKey?: string;
  fetchFn?: FetchLike;
}

export interface SieveOptions {
  /** Test/override hooks for the HTTP boundary and backoff sleeps. */
  client?: ClientOverrides;
  /** Set false in tests/CLI loops to keep this call from starting timers. */
  autoSchedule?: boolean;
  sleep?: (ms: number) => Promise<void>;
  retryBaseMs?: number;
  /** Observability hook used by waitForScrape (progress logs). */
  onPoll?: (outcome: PollOutcome, attempt: number) => void;
}

/** Returns null when sieve is not configured — callers must stay inert. */
export function makeClient(overrides: ClientOverrides = {}): SieveClient | null {
  const apiKey = overrides.apiKey ?? loadSieveApiKey();
  if (!apiKey) return null;
  return {
    baseUrl: (overrides.baseUrl ?? SIEVE_BASE_URL).replace(/\/+$/, ""),
    apiKey,
    fetchFn: overrides.fetchFn ?? ((url, init) => fetch(url, init)),
  };
}

function authHeaders(client: SieveClient, extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${client.apiKey}`, ...extra };
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface BuiltRequest {
  url: string;
  init: RequestInit;
}

/* ------------------------------------------------------------------ */
/* Request building (pure — covered by tests)                          */
/* ------------------------------------------------------------------ */

export interface ScrapeInput {
  /** Plain-language instruction (required). */
  instruction: string;
  /** Public http(s) pages. */
  targetUrls?: string[];
  /** Expected columns. */
  fields?: string[];
  /** Advisory JSON Schema. */
  schema?: unknown;
  /** Strict JSON Schema 2020-12, ≤32KB. */
  outputSchema?: unknown;
  tableShape?: "long" | "wide";
  complianceMode?: "conservative" | "regular" | "yolo";
}

export function buildScrapeBody(input: ScrapeInput): Record<string, unknown> {
  if (typeof input.instruction !== "string" || input.instruction.trim() === "") {
    throw new SieveError("bad_request", "instruction is required");
  }
  const body: Record<string, unknown> = {
    instruction: input.instruction.trim(),
    compliance_mode: input.complianceMode ?? "regular", // "yolo" only if the caller explicitly opts in
  };
  if (input.targetUrls?.length) {
    for (const raw of input.targetUrls) {
      let parsed: URL;
      try {
        parsed = new URL(raw);
      } catch {
        throw new SieveError("bad_request", `target_urls entries must be public http(s) URLs: ${raw}`);
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new SieveError("bad_request", `target_urls entries must be http(s): ${raw}`);
      }
    }
    body.target_urls = input.targetUrls;
  }
  if (input.fields?.length) body.fields = input.fields;
  if (input.schema !== undefined) body.schema = input.schema;
  if (input.outputSchema !== undefined) {
    const size = Buffer.byteLength(JSON.stringify(input.outputSchema) ?? "", "utf8");
    if (size > MAX_OUTPUT_SCHEMA_BYTES) {
      throw new SieveError("bad_request", `output_schema is ${size} bytes; the API caps it at ${MAX_OUTPUT_SCHEMA_BYTES}`);
    }
    body.output_schema = input.outputSchema;
  }
  if (input.tableShape !== undefined) {
    if (input.tableShape !== "long" && input.tableShape !== "wide") {
      throw new SieveError("bad_request", `table_shape must be "long" or "wide", got ${String(input.tableShape)}`);
    }
    body.table_shape = input.tableShape;
  }
  return body;
}

/** Start a run: POST /api/scrapes. */
export function buildScrapeRequest(input: ScrapeInput, client: SieveClient): BuiltRequest {
  return {
    url: `${client.baseUrl}/api/scrapes`,
    init: {
      method: "POST",
      headers: authHeaders(client, { "content-type": "application/json" }),
      body: JSON.stringify(buildScrapeBody(input)),
      signal: AbortSignal.timeout(POST_TIMEOUT_MS),
    },
  };
}

/** Poll a run: GET /api/scrapes/<session_id>. */
export function buildPollRequest(sessionId: string, client: SieveClient): BuiltRequest {
  return {
    url: `${client.baseUrl}/api/scrapes/${encodeURIComponent(sessionId)}`,
    init: {
      method: "GET",
      headers: authHeaders(client),
      signal: AbortSignal.timeout(GET_TIMEOUT_MS),
    },
  };
}

/** Follow-up turn: POST /api/scrapes/<session_id>/messages (same body fields). */
export function buildFollowUpRequest(sessionId: string, input: ScrapeInput, client: SieveClient): BuiltRequest {
  return {
    url: `${client.baseUrl}/api/scrapes/${encodeURIComponent(sessionId)}/messages`,
    init: {
      method: "POST",
      headers: authHeaders(client, { "content-type": "application/json" }),
      body: JSON.stringify(buildScrapeBody(input)),
      signal: AbortSignal.timeout(POST_TIMEOUT_MS),
    },
  };
}

/** files[].url is relative: prefix the base URL (absolute URLs pass through). */
export function resolveFileUrl(baseUrl: string, fileUrl: string): string {
  if (/^https?:\/\//i.test(fileUrl)) return fileUrl;
  return `${baseUrl.replace(/\/+$/, "")}${fileUrl.startsWith("/") ? "" : "/"}${fileUrl}`;
}

export function buildFileRequest(baseUrl: string, fileUrl: string, client: SieveClient): BuiltRequest {
  return {
    url: resolveFileUrl(baseUrl, fileUrl),
    init: {
      method: "GET",
      headers: authHeaders(client),
      signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
    },
  };
}

/* Device login (bootstrap — no key exists yet, so no Authorization header). */

export function buildDeviceCodeRequest(clientName: string, client: Pick<SieveClient, "baseUrl" | "fetchFn">): BuiltRequest {
  return {
    url: `${client.baseUrl}/api/auth/device/code`,
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: clientName }),
      signal: AbortSignal.timeout(POST_TIMEOUT_MS),
    },
  };
}

export function buildDeviceTokenRequest(deviceCode: string, client: Pick<SieveClient, "baseUrl" | "fetchFn">): BuiltRequest {
  return {
    url: `${client.baseUrl}/api/auth/device/token`,
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ device_code: deviceCode }),
      signal: AbortSignal.timeout(POST_TIMEOUT_MS),
    },
  };
}

export interface DeviceCodeSession {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete: string;
  intervalMs: number;
  expiresAt: number;
}

export function parseDeviceCodeResponse(payload: unknown, nowMs = Date.now()): DeviceCodeSession {
  const p = (payload ?? {}) as Record<string, unknown>;
  if (typeof p.device_code !== "string" || !p.device_code) {
    throw new SieveError("protocol", "device/code response is missing device_code");
  }
  if (typeof p.user_code !== "string" || !p.user_code) {
    throw new SieveError("protocol", "device/code response is missing user_code");
  }
  const verificationUriComplete =
    typeof p.verification_uri_complete === "string" && p.verification_uri_complete
      ? p.verification_uri_complete
      : typeof p.verification_uri === "string"
        ? p.verification_uri
        : null;
  if (!verificationUriComplete) {
    throw new SieveError("protocol", "device/code response is missing verification_uri");
  }
  const expiresIn = typeof p.expires_in === "number" ? p.expires_in : 600;
  const interval = typeof p.interval === "number" ? p.interval : 5;
  return {
    deviceCode: p.device_code,
    userCode: p.user_code,
    verificationUri: typeof p.verification_uri === "string" ? p.verification_uri : verificationUriComplete,
    verificationUriComplete,
    intervalMs: interval * 1000,
    expiresAt: nowMs + expiresIn * 1000,
  };
}

export type DeviceTokenOutcome =
  | { kind: "pending"; slowDown: boolean }
  | { kind: "access_denied" }
  | { kind: "expired" }
  | { kind: "success"; apiKey: string; keyName?: string }
  | { kind: "error"; message: string };

/** Device token polling: 400 + error code drives the flow; success returns the key exactly once. */
export function classifyDeviceToken(status: number, payload: unknown): DeviceTokenOutcome {
  if (status >= 200 && status < 300) {
    const p = (payload ?? {}) as Record<string, unknown>;
    if (typeof p.api_key !== "string" || !p.api_key) {
      return { kind: "error", message: "device/token success response is missing api_key" };
    }
    return {
      kind: "success",
      apiKey: p.api_key,
      keyName: typeof p.key_name === "string" ? p.key_name : undefined,
    };
  }
  if (status === 400) {
    const p = (payload ?? {}) as Record<string, unknown>;
    const err = typeof p.error === "string" ? p.error : null;
    if (err === "authorization_pending") return { kind: "pending", slowDown: false };
    if (err === "slow_down") return { kind: "pending", slowDown: true };
    if (err === "access_denied") return { kind: "access_denied" };
    if (err === "expired_token") return { kind: "expired" };
    return { kind: "error", message: `device/token failed: ${err ?? `HTTP ${status}`}` };
  }
  return { kind: "error", message: `unexpected device/token response (HTTP ${status})` };
}

/* ------------------------------------------------------------------ */
/* POST semantics: never retry a POST on timeout/network (the first    */
/* call may have succeeded and spent credits). 429/5xx ARE safe to      */
/* retry — no run was created. GETs retry freely with backoff.          */
/* ------------------------------------------------------------------ */

async function postWithSafeRetries(client: SieveClient, url: string, init: () => RequestInit, opts: SieveOptions): Promise<Response> {
  const attempts = 3;
  const base = opts.retryBaseMs ?? 1_000;
  const sleep = opts.sleep ?? defaultSleep;
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await client.fetchFn(url, init());
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new SieveError("network", `POST ${url} did not get a response (${message}) — not retried, the call may have been accepted`, { status: 0 });
    }
    if ((res.status === 429 || res.status >= 500) && attempt < attempts) {
      await sleep(parseRetryAfter(res.headers.get("retry-after")) ?? base * 2 ** (attempt - 1));
      continue;
    }
    return res;
  }
}

/* ------------------------------------------------------------------ */
/* Status handling (pure — covered by tests)                           */
/* ------------------------------------------------------------------ */

export interface SieveFile {
  name: string;
  size?: number;
  ext?: string;
  url: string;
}

export interface ScrapeDone {
  summary?: string;
  files: SieveFile[];
  /** schema_conformance.status: pass | partial | fail | not_checkable | no_artifact */
  conformance: string | null;
  result?: unknown;
  /** Conversation turn count from the payload, when present. */
  turns: number | null;
}

export type PollOutcome =
  | { kind: "pending" }
  | { kind: "done"; data: ScrapeDone }
  | { kind: "refused"; code: string }
  | { kind: "error"; message: string };

export function extractTurns(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.length;
  return null;
}

/**
 * running (and queued — the 202 state) → keep polling; done → read the payload;
 * refused → terminal; anything else is an error. Schema-repair turns also read running.
 */
export function classifyPoll(payload: unknown): PollOutcome {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return { kind: "error", message: `poll response is not an object: ${JSON.stringify(payload)?.slice(0, 120)}` };
  }
  const p = payload as Record<string, unknown>;
  const status = p.status;
  if (status === "running" || status === "queued") return { kind: "pending" };
  if (status === "done") {
    const sc = (typeof p.schema_conformance === "object" && p.schema_conformance !== null
      ? p.schema_conformance
      : {}) as Record<string, unknown>;
    const files: SieveFile[] = [];
    if (Array.isArray(p.files)) {
      for (const raw of p.files) {
        if (typeof raw === "object" && raw !== null) {
          const f = raw as Record<string, unknown>;
          if (typeof f.url === "string" && f.url) {
            files.push({
              name: typeof f.name === "string" && f.name ? f.name : "file",
              size: typeof f.size === "number" ? f.size : undefined,
              ext: typeof f.ext === "string" ? f.ext : undefined,
              url: f.url,
            });
          }
        }
      }
    }
    return {
      kind: "done",
      data: {
        summary: typeof p.summary === "string" ? p.summary : undefined,
        files,
        conformance: typeof sc.status === "string" ? sc.status : null,
        result: p.result,
        turns: extractTurns(p.turns),
      },
    };
  }
  if (status === "refused") {
    const refusal = (typeof p.refusal === "object" && p.refusal !== null ? p.refusal : {}) as Record<string, unknown>;
    return { kind: "refused", code: typeof refusal.code === "string" ? refusal.code : "unknown" };
  }
  return { kind: "error", message: `unknown sieve status: ${JSON.stringify(status)}` };
}

/**
 * Follow-up completion check: status must be done AND turns must have advanced
 * past the baseline recorded before the message was sent — otherwise the done
 * payload is still the previous answer.
 */
export function followUpReady(outcome: PollOutcome, turnsSeenBaseline: number): boolean {
  if (outcome.kind !== "done") return false;
  const turns = outcome.data.turns;
  return turns !== null && turns > turnsSeenBaseline;
}

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

export function getScrape(sessionId: string): SieveScrapeRow | undefined {
  return db.prepare("SELECT * FROM sieve_scrapes WHERE session_id = ?").get(sessionId) as unknown as SieveScrapeRow | undefined;
}

export function listResumableScrapes(): SieveScrapeRow[] {
  return db.prepare("SELECT * FROM sieve_scrapes WHERE status IN ('queued','running') ORDER BY created_at").all() as unknown as SieveScrapeRow[];
}

/** Durably record the session_id the moment the API accepts the run — before polling starts. */
export function recordScrape(sessionId: string, instruction: string): void {
  const t = Date.now();
  db.prepare(
    `INSERT INTO sieve_scrapes (session_id, instruction, status, expected_turn, turns_seen, created_at, updated_at)
     VALUES (?, ?, 'queued', 0, 0, ?, ?)
     ON CONFLICT(session_id) DO UPDATE SET updated_at = excluded.updated_at`,
  ).run(sessionId, instruction, t, t);
}

function markRunning(sessionId: string): void {
  db.prepare(
    "UPDATE sieve_scrapes SET status = 'running', updated_at = ? WHERE session_id = ? AND status IN ('queued','running')",
  ).run(Date.now(), sessionId);
}

function markDone(sessionId: string, data: ScrapeDone, rawPayload: unknown): void {
  const row = getScrape(sessionId);
  const turnsSeen = data.turns !== null ? Math.max(row?.turns_seen ?? 0, data.turns) : (row?.turns_seen ?? 0);
  db.prepare(
    `UPDATE sieve_scrapes SET status = 'done', payload = ?, conformance = ?, turns_seen = ?, error = NULL, updated_at = ?
     WHERE session_id = ?`,
  ).run(JSON.stringify(rawPayload ?? null), data.conformance, turnsSeen, Date.now(), sessionId);
}

function markRefused(sessionId: string, code: string): void {
  db.prepare(
    "UPDATE sieve_scrapes SET status = 'refused', refusal_code = ?, updated_at = ? WHERE session_id = ?",
  ).run(code, Date.now(), sessionId);
}

function markError(sessionId: string, message: string): void {
  db.prepare(
    "UPDATE sieve_scrapes SET status = 'error', error = ?, updated_at = ? WHERE session_id = ?",
  ).run(message.slice(0, 500), Date.now(), sessionId);
}

/* ------------------------------------------------------------------ */
/* Polling job (market.ts timer pattern: module map + start/stop)      */
/* ------------------------------------------------------------------ */

const pollTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pollDelays = new Map<string, number>();

function clearPollTimer(sessionId: string): void {
  const existing = pollTimers.get(sessionId);
  if (existing) clearTimeout(existing);
  pollTimers.delete(sessionId);
}

function schedulePoll(sessionId: string, delayMs: number): void {
  clearPollTimer(sessionId);
  const timer = setTimeout(() => {
    pollTimers.delete(sessionId);
    void pollScrape(sessionId);
  }, delayMs);
  timer.unref?.();
  pollTimers.set(sessionId, timer);
}

function nextDelay(previous: number): number {
  return Math.min(SIEVE_POLL_MAX_MS, Math.max(SIEVE_POLL_MIN_MS, Math.round(previous * 1.6)));
}

/** One poll: GET + durable row update. Network/5xx/429 → pending (caller backs off). */
async function executePoll(sessionId: string, opts: SieveOptions): Promise<PollOutcome> {
  const client = makeClient(opts.client);
  if (!client) {
    markError(sessionId, "sieve is not configured (SIEVE_API_KEY missing)");
    return { kind: "error", message: "sieve is not configured (SIEVE_API_KEY missing)" };
  }
  const { url, init } = buildPollRequest(sessionId, client);
  let res: Response;
  try {
    res = await client.fetchFn(url, init);
  } catch {
    // Network error on GET: retry with backoff (a poll creates nothing).
    return { kind: "pending" };
  }
  if (res.status === 429 || res.status >= 500) return { kind: "pending" };
  if (!res.ok) {
    const detail = await readErrorDetail(res);
    const err = mapHttpError(res.status, parseRetryAfter(res.headers.get("retry-after")), detail);
    markError(sessionId, err.message);
    return { kind: "error", message: err.message };
  }
  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    // Response arrived but isn't JSON (proxy hiccup): transient, back off.
    return { kind: "pending" };
  }
  const outcome = classifyPoll(payload);
  if (outcome.kind === "pending") {
    markRunning(sessionId);
    return outcome;
  }
  if (outcome.kind === "done") {
    const row = getScrape(sessionId);
    const isFollowUp = (row?.expected_turn ?? 0) > 0;
    if (isFollowUp && !followUpReady(outcome, row?.turns_seen ?? 0)) {
      // done, but turns haven't advanced — this is still the previous answer.
      return { kind: "pending" };
    }
    markDone(sessionId, outcome.data, payload);
    return outcome;
  }
  if (outcome.kind === "refused") {
    markRefused(sessionId, outcome.code);
    return outcome;
  }
  markError(sessionId, outcome.message);
  return outcome;
}

/**
 * Background poll job for one session (rescheduled while pending, 5s → 30s).
 * Terminal states stop the timer and persist the outcome.
 */
export async function pollScrape(sessionId: string, opts: SieveOptions = {}): Promise<PollOutcome> {
  const outcome = await executePoll(sessionId, opts);
  if (opts.autoSchedule === false) return outcome;
  if (outcome.kind === "pending") {
    const previous = pollDelays.get(sessionId) ?? SIEVE_POLL_MIN_MS;
    const delay = nextDelay(previous);
    pollDelays.set(sessionId, delay);
    schedulePoll(sessionId, delay);
  } else {
    pollDelays.delete(sessionId);
    clearPollTimer(sessionId);
  }
  return outcome;
}

/** Await-based loop for CLI/scripts: no timers, same executePoll logic. */
export async function waitForScrape(sessionId: string, opts: SieveOptions = {}): Promise<PollOutcome> {
  const sleep = opts.sleep ?? defaultSleep;
  let delay = SIEVE_POLL_MIN_MS;
  let attempt = 0;
  for (;;) {
    const outcome = await executePoll(sessionId, opts);
    attempt++;
    opts.onPoll?.(outcome, attempt);
    if (outcome.kind !== "pending") return outcome;
    await sleep(delay);
    delay = nextDelay(delay);
  }
}

/** Resume polling for runs that were queued/running when the process stopped. Call from the server entry alongside startMarket(). */
export function resumeSieveJobs(): number {
  if (!isSieveConfigured()) return 0;
  let n = 0;
  for (const row of listResumableScrapes()) {
    pollDelays.set(row.session_id, SIEVE_POLL_MIN_MS);
    schedulePoll(row.session_id, 0);
    n++;
  }
  return n;
}

export function stopSieveJobs(): void {
  for (const timer of pollTimers.values()) clearTimeout(timer);
  pollTimers.clear();
  pollDelays.clear();
}

/* ------------------------------------------------------------------ */
/* Public operations                                                   */
/* ------------------------------------------------------------------ */

export interface StartResult {
  sessionId: string;
  /** Where to poll — informational; polling uses buildPollRequest. */
  poll: string;
}

/**
 * Start a run. POST /api/scrapes has no idempotency key and spends credits:
 * it is NEVER retried after a timeout/network error (429/5xx are safe and are
 * retried). On 202 the session_id is persisted before anything else.
 */
export async function startScrape(input: ScrapeInput, opts: SieveOptions = {}): Promise<StartResult> {
  const client = makeClient(opts.client);
  if (!client) throw new SieveError("not_configured", "sieve is not configured (SIEVE_API_KEY missing or empty)");
  const { url, init } = buildScrapeRequest(input, client);
  const res = await postWithSafeRetries(client, url, () => init, opts);
  if (!res.ok) {
    const detail = await readErrorDetail(res);
    throw mapHttpError(res.status, parseRetryAfter(res.headers.get("retry-after")), detail);
  }
  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new SieveError("protocol", "sieve accepted the run but returned a non-JSON body");
  }
  const p = (payload ?? {}) as Record<string, unknown>;
  if (typeof p.session_id !== "string" || !p.session_id) {
    throw new SieveError("protocol", "sieve accepted the run but returned no session_id");
  }
  // Durable record FIRST — a crash after this point resumes instead of re-running.
  recordScrape(p.session_id, input.instruction);
  if (opts.autoSchedule !== false) {
    pollDelays.set(p.session_id, SIEVE_POLL_MIN_MS);
    schedulePoll(p.session_id, SIEVE_POLL_MIN_MS);
  }
  return {
    sessionId: p.session_id,
    poll: typeof p.poll === "string" ? p.poll : `/api/scrapes/${p.session_id}`,
  };
}

export interface FollowUpResult {
  sessionId: string;
  /** Turn number now expected; recorded BEFORE the POST so a crash still resumes. */
  expectedTurn: number;
}

const MAX_FOLLOWUP_ATTEMPTS = 10;

/**
 * Follow-up turn. Turns are recorded first, then the POST goes out; 409 means a
 * turn is in flight → wait and resend (same expectation, no double-count).
 * Network errors are never retried (the first call may have landed).
 */
export async function sendFollowUp(sessionId: string, input: ScrapeInput, opts: SieveOptions = {}): Promise<FollowUpResult> {
  const client = makeClient(opts.client);
  if (!client) throw new SieveError("not_configured", "sieve is not configured (SIEVE_API_KEY missing or empty)");
  const row = getScrape(sessionId);
  if (!row) throw new SieveError("not_found", `no recorded scrape session ${sessionId}`);
  const body = JSON.stringify(buildScrapeBody(input)); // validate before recording anything
  const baselineTurns = row.turns_seen;
  const previousStatus = row.status;
  const expectedTurn = baselineTurns + 1;
  const sleep = opts.sleep ?? defaultSleep;

  // Record the expected turn BEFORE the network call (crash-resume contract).
  db.prepare(
    "UPDATE sieve_scrapes SET expected_turn = ?, status = 'running', updated_at = ? WHERE session_id = ?",
  ).run(expectedTurn, Date.now(), sessionId);

  const url = `${client.baseUrl}/api/scrapes/${encodeURIComponent(sessionId)}/messages`;
  const makeInit = (): RequestInit => ({
    method: "POST",
    headers: authHeaders(client, { "content-type": "application/json" }),
    body,
    signal: AbortSignal.timeout(POST_TIMEOUT_MS),
  });

  let safeRetries = 0;
  for (let attempt = 1; attempt <= MAX_FOLLOWUP_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      res = await client.fetchFn(url, makeInit());
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Turn stays recorded: resume polling reveals whether it landed.
      throw new SieveError("network", `follow-up POST did not get a response (${message}) — not retried; polling will show whether the turn was accepted`, { status: 0 });
    }
    if (res.status === 409) {
      // A turn is in flight: wait, then resend.
      await sleep(parseRetryAfter(res.headers.get("retry-after")) ?? 5_000);
      continue;
    }
    if ((res.status === 429 || res.status >= 500) && safeRetries < 2) {
      safeRetries++;
      await sleep(parseRetryAfter(res.headers.get("retry-after")) ?? (opts.retryBaseMs ?? 1_000) * 2 ** safeRetries);
      continue;
    }
    if (!res.ok) {
      // Definite rejection: roll the expectation back to the recorded baseline.
      db.prepare(
        "UPDATE sieve_scrapes SET expected_turn = ?, status = ?, updated_at = ? WHERE session_id = ?",
      ).run(baselineTurns, previousStatus, Date.now(), sessionId);
      const detail = await readErrorDetail(res);
      throw mapHttpError(res.status, parseRetryAfter(res.headers.get("retry-after")), detail);
    }
    if (opts.autoSchedule !== false) {
      pollDelays.set(sessionId, SIEVE_POLL_MIN_MS);
      schedulePoll(sessionId, SIEVE_POLL_MIN_MS);
    }
    return { sessionId, expectedTurn };
  }
  throw new SieveError("protocol", `follow-up still in flight (409) after ${MAX_FOLLOWUP_ATTEMPTS} resends`);
}

/** GET /api/me/credits — plan, limit, used, remaining. */
export async function getCredits(opts: SieveOptions = {}): Promise<Record<string, unknown>> {
  const client = makeClient(opts.client);
  if (!client) throw new SieveError("not_configured", "sieve is not configured (SIEVE_API_KEY missing or empty)");
  let res: Response;
  try {
    res = await client.fetchFn(`${client.baseUrl}/api/me/credits`, {
      method: "GET",
      headers: authHeaders(client),
      signal: AbortSignal.timeout(GET_TIMEOUT_MS),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new SieveError("network", `GET /api/me/credits failed (${message}) — retry with backoff`, { status: 0 });
  }
  if (res.status === 429 || res.status >= 500) {
    throw mapHttpError(res.status, parseRetryAfter(res.headers.get("retry-after")));
  }
  if (!res.ok) {
    const detail = await readErrorDetail(res);
    throw mapHttpError(res.status, parseRetryAfter(res.headers.get("retry-after")), detail);
  }
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    throw new SieveError("protocol", "credits endpoint returned a non-JSON body");
  }
}

/** Download a delivered file (Bearer header; relative URLs prefixed with the base). */
export async function downloadFile(sessionId: string, file: SieveFile, opts: SieveOptions = {}): Promise<Buffer> {
  const client = makeClient(opts.client);
  if (!client) throw new SieveError("not_configured", "sieve is not configured (SIEVE_API_KEY missing or empty)");
  const { url, init } = buildFileRequest(client.baseUrl, file.url, client);
  let res: Response;
  try {
    res = await client.fetchFn(url, init);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new SieveError("network", `file download failed (${message}) — not retried automatically`, { status: 0 });
  }
  if (!res.ok) {
    const detail = await readErrorDetail(res);
    throw mapHttpError(res.status, parseRetryAfter(res.headers.get("retry-after")), detail);
  }
  return Buffer.from(await res.arrayBuffer());
}

/* ------------------------------------------------------------------ */
/* Device login persistence (pending flow survives across runs)        */
/* ------------------------------------------------------------------ */

export function loadPendingDevice(): (DeviceCodeSession & { savedAt: number }) | null {
  if (!existsSync(deviceFile)) return null;
  try {
    const parsed = JSON.parse(readFileSync(deviceFile, "utf8")) as DeviceCodeSession & { savedAt: number };
    if (typeof parsed.deviceCode !== "string" || typeof parsed.expiresAt !== "number") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function savePendingDevice(session: DeviceCodeSession): void {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(deviceFile, JSON.stringify({ ...session, savedAt: Date.now() }, null, 2), { mode: 0o600 });
  chmodSync(deviceFile, 0o600);
}

export function clearPendingDevice(): void {
  if (existsSync(deviceFile)) {
    try {
      rmSync(deviceFile);
    } catch {
      /* best effort */
    }
  }
}

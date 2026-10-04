/**
 * Sieve integration tests (node:test — built into Node, no extra dependencies).
 *
 * Recorded responses exist only at the HTTP boundary (an injected fetchFn);
 * everything under test is the real production code in sieve.ts.
 *
 *   npm --prefix server run test
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FetchLike, PollOutcome, SieveClient, SieveError } from "./sieve.ts";

// Point the SQLite store at a throwaway dir before importing anything that
// touches the database, and make sure no ambient key leaks into the tests.
process.env.MERIDIAN_DATA_DIR = mkdtempSync(join(tmpdir(), "sieve-test-"));
delete process.env.SIEVE_API_KEY;

const sieve = await import("./sieve.ts");
const { db } = await import("./db.ts");

const BASE = "https://sieve.test";
const KEY = "test-key";

/* ------------------------------------------------------------------ */
/* HTTP-boundary helpers                                               */
/* ------------------------------------------------------------------ */

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

type Recorded = Response | Error;

/** A fetch that replays recorded responses in order and captures each call. */
function recorder(...responses: Recorded[]): { calls: { url: string; init: RequestInit }[]; fetchFn: FetchLike } {
  const queue = [...responses];
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init: init ?? {} });
    const next = queue.shift();
    if (next === undefined) throw new Error("recorder: no more recorded responses");
    if (next instanceof Error) throw next;
    return next;
  };
  return { calls, fetchFn };
}

const noSleep = async (): Promise<void> => {};
const clientOf = (fetchFn: FetchLike) => ({ apiKey: KEY, baseUrl: BASE, fetchFn });

/* ------------------------------------------------------------------ */
/* 1. Request building                                                 */
/* ------------------------------------------------------------------ */

describe("request building", () => {
  test("scrape body defaults to compliance_mode regular and omits unset optionals", () => {
    const body = sieve.buildScrapeBody({ instruction: "  extract things  " });
    assert.equal(body.instruction, "extract things");
    assert.equal(body.compliance_mode, "regular");
    assert.equal(body.target_urls, undefined);
    assert.equal(body.fields, undefined);
    assert.equal(body.schema, undefined);
    assert.equal(body.output_schema, undefined);
    assert.equal(body.table_shape, undefined);
  });

  test("scrape body includes every optional field when provided", () => {
    const body = sieve.buildScrapeBody({
      instruction: "collect rows",
      targetUrls: ["https://example.com/page"],
      fields: ["title", "price"],
      schema: { type: "object" },
      outputSchema: { type: "object", properties: {} },
      tableShape: "wide",
      complianceMode: "conservative",
    });
    assert.deepEqual(body.target_urls, ["https://example.com/page"]);
    assert.deepEqual(body.fields, ["title", "price"]);
    assert.deepEqual(body.schema, { type: "object" });
    assert.deepEqual(body.output_schema, { type: "object", properties: {} });
    assert.equal(body.table_shape, "wide");
    assert.equal(body.compliance_mode, "conservative");
  });

  test("yolo is only used on explicit opt-in", () => {
    assert.equal(sieve.buildScrapeBody({ instruction: "x" }).compliance_mode, "regular");
    assert.equal(sieve.buildScrapeBody({ instruction: "x", complianceMode: "yolo" }).compliance_mode, "yolo");
  });

  test("instruction is required", () => {
    assert.throws(() => sieve.buildScrapeBody({ instruction: "   " }), (err: unknown) => (err as SieveError).kind === "bad_request");
  });

  test("target_urls must be public http(s)", () => {
    assert.throws(() => sieve.buildScrapeBody({ instruction: "x", targetUrls: ["file:///etc/passwd"] }), (err: unknown) => (err as SieveError).kind === "bad_request");
    assert.throws(() => sieve.buildScrapeBody({ instruction: "x", targetUrls: ["not a url"] }), (err: unknown) => (err as SieveError).kind === "bad_request");
  });

  test("output_schema over 32KB is rejected client-side", () => {
    const huge = { type: "object", properties: { blob: { const: "x".repeat(sieve.MAX_OUTPUT_SCHEMA_BYTES) } } };
    assert.throws(() => sieve.buildScrapeBody({ instruction: "x", outputSchema: huge }), (err: unknown) => (err as SieveError).kind === "bad_request");
  });

  test("table_shape validates long|wide", () => {
    assert.throws(
      () => sieve.buildScrapeBody({ instruction: "x", tableShape: "diagonal" as unknown as "long" }),
      (err: unknown) => (err as SieveError).kind === "bad_request",
    );
  });

  test("start request: POST /api/scrapes with Bearer auth and JSON body", () => {
    const client: SieveClient = { baseUrl: BASE, apiKey: KEY, fetchFn: recorder().fetchFn };
    const req = sieve.buildScrapeRequest({ instruction: "extract quotes" }, client);
    assert.equal(req.url, `${BASE}/api/scrapes`);
    assert.equal(req.init.method, "POST");
    const headers = req.init.headers as Record<string, string>;
    assert.equal(headers.Authorization, `Bearer ${KEY}`);
    assert.equal(headers["content-type"], "application/json");
    const parsed = JSON.parse(String(req.init.body)) as Record<string, unknown>;
    assert.equal(parsed.instruction, "extract quotes");
    assert.equal(parsed.compliance_mode, "regular");
  });

  test("poll request: GET /api/scrapes/<id> with Bearer auth, no body", () => {
    const client: SieveClient = { baseUrl: BASE, apiKey: KEY, fetchFn: recorder().fetchFn };
    const req = sieve.buildPollRequest("abc-123", client);
    assert.equal(req.url, `${BASE}/api/scrapes/abc-123`);
    assert.equal(req.init.method, "GET");
    assert.equal((req.init.headers as Record<string, string>).Authorization, `Bearer ${KEY}`);
    assert.equal(req.init.body, undefined);
  });

  test("follow-up request targets /messages with the same body fields", () => {
    const client: SieveClient = { baseUrl: BASE, apiKey: KEY, fetchFn: recorder().fetchFn };
    const req = sieve.buildFollowUpRequest("abc-123", { instruction: "now the authors" }, client);
    assert.equal(req.url, `${BASE}/api/scrapes/abc-123/messages`);
    assert.equal(req.init.method, "POST");
    const parsed = JSON.parse(String(req.init.body)) as Record<string, unknown>;
    assert.equal(parsed.instruction, "now the authors");
    assert.equal(parsed.compliance_mode, "regular");
  });

  test("file urls: relative gets the base prefix, absolute passes through", () => {
    assert.equal(sieve.resolveFileUrl(BASE, "/files/out.csv"), `${BASE}/files/out.csv`);
    assert.equal(sieve.resolveFileUrl(BASE, "files/out.csv"), `${BASE}/files/out.csv`);
    assert.equal(sieve.resolveFileUrl(BASE, "https://cdn.test/out.csv"), "https://cdn.test/out.csv");
    const client: SieveClient = { baseUrl: BASE, apiKey: KEY, fetchFn: recorder().fetchFn };
    const req = sieve.buildFileRequest(BASE, "/files/out.csv", client);
    assert.equal(req.url, `${BASE}/files/out.csv`);
    assert.equal((req.init.headers as Record<string, string>).Authorization, `Bearer ${KEY}`);
  });
});

/* ------------------------------------------------------------------ */
/* 2. Status handling                                                  */
/* ------------------------------------------------------------------ */

describe("status handling", () => {
  test("running → pending (keep polling)", () => {
    assert.deepEqual(sieve.classifyPoll({ status: "running" }), { kind: "pending" });
  });

  test("queued (the 202 state) → pending", () => {
    assert.deepEqual(sieve.classifyPoll({ status: "queued" }), { kind: "pending" });
  });

  test("done → summary, files, conformance, result, turns", () => {
    const payload = {
      status: "done",
      summary: "3 quotes extracted",
      files: [
        { name: "quotes.csv", size: 128, ext: "csv", url: "/files/quotes.csv" },
        { name: 42, url: "/files/bad-name" }, // malformed name tolerated
        { name: "no-url.csv" }, // dropped: no url
      ],
      schema_conformance: { status: "pass" },
      result: { rows: 3 },
      turns: 1,
    };
    const outcome = sieve.classifyPoll(payload);
    assert.equal(outcome.kind, "done");
    if (outcome.kind !== "done") return;
    assert.equal(outcome.data.summary, "3 quotes extracted");
    assert.equal(outcome.data.conformance, "pass");
    assert.deepEqual(outcome.data.result, { rows: 3 });
    assert.equal(outcome.data.turns, 1);
    assert.deepEqual(outcome.data.files, [
      { name: "quotes.csv", size: 128, ext: "csv", url: "/files/quotes.csv" },
      { name: "file", size: undefined, ext: undefined, url: "/files/bad-name" },
    ]);
  });

  test("done with a failing conformance keeps the fail status visible", () => {
    const outcome = sieve.classifyPoll({ status: "done", schema_conformance: { status: "fail" }, files: [] });
    assert.equal(outcome.kind, "done");
    if (outcome.kind !== "done") return;
    assert.equal(outcome.data.conformance, "fail");
  });

  test("done with turns as an array uses its length", () => {
    const outcome = sieve.classifyPoll({ status: "done", turns: [{}, {}], files: [] });
    assert.equal(outcome.kind, "done");
    if (outcome.kind !== "done") return;
    assert.equal(outcome.data.turns, 2);
  });

  test("refused → terminal with refusal.code", () => {
    const outcome = sieve.classifyPoll({ status: "refused", refusal: { code: "quota" } });
    assert.deepEqual(outcome, { kind: "refused", code: "quota" });
    assert.deepEqual(sieve.classifyPoll({ status: "refused" }), { kind: "refused", code: "unknown" });
  });

  test("unknown status → error", () => {
    const outcome = sieve.classifyPoll({ status: "exploded" });
    assert.equal(outcome.kind, "error");
    if (outcome.kind !== "error") return;
    assert.match(outcome.message, /exploded/);
  });

  test("non-object payload → error", () => {
    assert.equal(sieve.classifyPoll("nope").kind, "error");
    assert.equal(sieve.classifyPoll(null).kind, "error");
    assert.equal(sieve.classifyPoll([1, 2]).kind, "error");
  });
});

/* ------------------------------------------------------------------ */
/* 3. Follow-up turn check                                             */
/* ------------------------------------------------------------------ */

describe("follow-up turn check", () => {
  test("extractTurns: number, array, or nothing", () => {
    assert.equal(sieve.extractTurns(3), 3);
    assert.equal(sieve.extractTurns([1, 2]), 2);
    assert.equal(sieve.extractTurns("3"), null);
    assert.equal(sieve.extractTurns(undefined), null);
  });

  test("done AND turns advanced → ready", () => {
    const done: PollOutcome = { kind: "done", data: { files: [], conformance: null, turns: 2 } };
    assert.equal(sieve.followUpReady(done, 1), true);
  });

  test("done but turns still at the baseline → NOT ready (would read the previous answer)", () => {
    const done: PollOutcome = { kind: "done", data: { files: [], conformance: null, turns: 1 } };
    assert.equal(sieve.followUpReady(done, 1), false);
  });

  test("done without turn information → NOT ready (keep polling)", () => {
    const done: PollOutcome = { kind: "done", data: { files: [], conformance: null, turns: null } };
    assert.equal(sieve.followUpReady(done, 1), false);
  });

  test("running / refused / error → not ready", () => {
    const baseline = 1;
    assert.equal(sieve.followUpReady({ kind: "pending" }, baseline), false);
    assert.equal(sieve.followUpReady({ kind: "refused", code: "quota" }, baseline), false);
    assert.equal(sieve.followUpReady({ kind: "error", message: "x" }, baseline), false);
  });
});

/* ------------------------------------------------------------------ */
/* 4. Error mapping                                                    */
/* ------------------------------------------------------------------ */

describe("error mapping", () => {
  test("HTTP statuses map to error kinds", () => {
    assert.equal(sieve.mapHttpError(400).kind, "bad_request");
    assert.equal(sieve.mapHttpError(401).kind, "unauthorized");
    assert.equal(sieve.mapHttpError(402).kind, "payment_required");
    assert.equal(sieve.mapHttpError(404).kind, "not_found");
    assert.equal(sieve.mapHttpError(429).kind, "rate_limited");
    assert.equal(sieve.mapHttpError(500).kind, "server");
    assert.equal(sieve.mapHttpError(503).kind, "server");
    assert.equal(sieve.mapHttpError(418).kind, "protocol");
  });

  test("429 carries Retry-After (seconds → ms, capped)", () => {
    assert.equal(sieve.mapHttpError(429, 7_000).retryAfterMs, 7_000);
    assert.equal(sieve.parseRetryAfter("7"), 7_000);
    assert.equal(sieve.parseRetryAfter("abc"), null);
    assert.equal(sieve.parseRetryAfter(null), null);
    assert.equal(sieve.parseRetryAfter("99999"), 300_000);
  });

  test("detail is folded into the message", () => {
    assert.match(sieve.mapHttpError(400, null, "missing field").message, /missing field/);
  });

  test("device token flow: authorization_pending / slow_down / access_denied / expired_token", () => {
    assert.deepEqual(sieve.classifyDeviceToken(400, { error: "authorization_pending" }), { kind: "pending", slowDown: false });
    assert.deepEqual(sieve.classifyDeviceToken(400, { error: "slow_down" }), { kind: "pending", slowDown: true });
    assert.deepEqual(sieve.classifyDeviceToken(400, { error: "access_denied" }), { kind: "access_denied" });
    assert.deepEqual(sieve.classifyDeviceToken(400, { error: "expired_token" }), { kind: "expired" });
  });

  test("device token success returns the key exactly once; odd responses are errors", () => {
    const ok = sieve.classifyDeviceToken(200, { api_key: "dc_sk_x", token_type: "Bearer", key_name: "freebuff" });
    assert.equal(ok.kind, "success");
    if (ok.kind === "success") {
      assert.equal(ok.apiKey, "dc_sk_x");
      assert.equal(ok.keyName, "freebuff");
    }
    assert.equal(sieve.classifyDeviceToken(200, {}).kind, "error");
    assert.equal(sieve.classifyDeviceToken(400, { error: "other" }).kind, "error");
    assert.equal(sieve.classifyDeviceToken(500, {}).kind, "error");
  });

  test("device code response parses into a session", () => {
    const session = sieve.parseDeviceCodeResponse(
      { device_code: "d", user_code: "WDJB-MJHT", verification_uri: "https://x/verify", verification_uri_complete: "https://x/verify?c=1", expires_in: 600, interval: 5 },
      1_000,
    );
    assert.equal(session.userCode, "WDJB-MJHT");
    assert.equal(session.verificationUriComplete, "https://x/verify?c=1");
    assert.equal(session.intervalMs, 5_000);
    assert.equal(session.expiresAt, 1_000 + 600_000);
    assert.throws(() => sieve.parseDeviceCodeResponse({}), (err: unknown) => (err as SieveError).kind === "protocol");
  });
});

/* ------------------------------------------------------------------ */
/* 5. Never retry POST on timeout; safe retries for 429/5xx            */
/* ------------------------------------------------------------------ */

describe("POST /api/scrapes retry semantics", () => {
  test("timeout/network error → exactly one attempt, no session recorded", async () => {
    const timeout = new Error("The operation was aborted due to timeout");
    timeout.name = "AbortError";
    const { calls, fetchFn } = recorder(timeout);
    await assert.rejects(
      sieve.startScrape({ instruction: "extract quotes" }, { client: clientOf(fetchFn), autoSchedule: false, sleep: noSleep }),
      (err: unknown) => err instanceof sieve.SieveError && err.kind === "network",
    );
    assert.equal(calls.length, 1, "POST must not be retried after a timeout");
    assert.equal(calls[0].init.method, "POST");
  });

  test("HTTP 400 → one attempt, bad_request, no retry", async () => {
    const { calls, fetchFn } = recorder(json(400, { error: "instruction required" }));
    await assert.rejects(
      sieve.startScrape({ instruction: "x" }, { client: clientOf(fetchFn), autoSchedule: false, sleep: noSleep }),
      (err: unknown) => err instanceof sieve.SieveError && err.kind === "bad_request",
    );
    assert.equal(calls.length, 1);
  });

  test("429/5xx ARE retried (no run was created) and land on 202", async () => {
    const { calls, fetchFn } = recorder(
      json(500, { error: "boom" }),
      json(429, { error: "slow down" }, { "retry-after": "0" }),
      json(202, { status: "queued", session_id: "ses_safe-retry", poll: "/api/scrapes/ses_safe-retry" }),
    );
    const result = await sieve.startScrape(
      { instruction: "extract quotes" },
      { client: clientOf(fetchFn), autoSchedule: false, sleep: noSleep },
    );
    assert.equal(result.sessionId, "ses_safe-retry");
    assert.equal(calls.length, 3);
    // And the session_id was persisted durably before anything else:
    const row = sieve.getScrape("ses_safe-retry");
    assert.ok(row, "session must be recorded on 202");
    assert.equal(row?.status, "queued");
    assert.equal(row?.instruction, "extract quotes");
  });

  test("auth header present on every scrape request", async () => {
    const { calls, fetchFn } = recorder(json(202, { status: "queued", session_id: "ses_auth" }));
    await sieve.startScrape({ instruction: "x" }, { client: clientOf(fetchFn), autoSchedule: false, sleep: noSleep });
    assert.equal((calls[0].init.headers as Record<string, string>).Authorization, `Bearer ${KEY}`);
  });

  test("startScrape without a configured key stays inert (not_configured, zero HTTP)", async () => {
    const { calls, fetchFn } = recorder();
    await assert.rejects(
      sieve.startScrape({ instruction: "x" }, { client: { baseUrl: BASE, apiKey: "", fetchFn }, autoSchedule: false }),
      (err: unknown) => err instanceof sieve.SieveError && err.kind === "not_configured",
    );
    assert.equal(calls.length, 0);
  });
});

/* ------------------------------------------------------------------ */
/* 6. Poll job state machine + follow-up recording                     */
/* ------------------------------------------------------------------ */

describe("polling updates durable state", () => {
  test("running → done lifecycle on an initial run", async () => {
    // Start: 202.
    const start = recorder(json(202, { status: "queued", session_id: "ses_life" }));
    await sieve.startScrape(
      { instruction: "lifecycle" },
      { client: clientOf(start.fetchFn), autoSchedule: false, sleep: noSleep },
    );
    assert.equal(sieve.getScrape("ses_life")?.status, "queued");

    // Poll 1: running.
    const running = recorder(json(200, { status: "running" }));
    const out1 = await sieve.pollScrape("ses_life", { client: clientOf(running.fetchFn), autoSchedule: false });
    assert.equal(out1.kind, "pending");
    assert.equal(sieve.getScrape("ses_life")?.status, "running");

    // Poll 2: done.
    const done = recorder(json(200, { status: "done", summary: "ok", files: [{ name: "o.csv", url: "/f/o.csv" }], schema_conformance: { status: "pass" }, result: { a: 1 } }));
    const out2 = await sieve.pollScrape("ses_life", { client: clientOf(done.fetchFn), autoSchedule: false });
    assert.equal(out2.kind, "done");
    const row = sieve.getScrape("ses_life");
    assert.equal(row?.status, "done");
    assert.equal(row?.conformance, "pass");
    assert.ok(row?.payload?.includes("\"a\":1"));
  });

  test("refused is terminal with its code", async () => {
    db.prepare("INSERT INTO sieve_scrapes (session_id, instruction, status, expected_turn, turns_seen, created_at, updated_at) VALUES (?, 'i', 'queued', 0, 0, ?, ?)").run("ses_ref", Date.now(), Date.now());
    const rec = recorder(json(200, { status: "refused", refusal: { code: "quota" } }));
    const out = await sieve.pollScrape("ses_ref", { client: clientOf(rec.fetchFn), autoSchedule: false });
    assert.deepEqual(out, { kind: "refused", code: "quota" });
    const row = sieve.getScrape("ses_ref");
    assert.equal(row?.status, "refused");
    assert.equal(row?.refusal_code, "quota");
  });

  test("unknown status marks the row as an error", async () => {
    db.prepare("INSERT INTO sieve_scrapes (session_id, instruction, status, expected_turn, turns_seen, created_at, updated_at) VALUES (?, 'i', 'running', 0, 0, ?, ?)").run("ses_bad", Date.now(), Date.now());
    const rec = recorder(json(200, { status: "kaboom" }));
    const out = await sieve.pollScrape("ses_bad", { client: clientOf(rec.fetchFn), autoSchedule: false });
    assert.equal(out.kind, "error");
    assert.equal(sieve.getScrape("ses_bad")?.status, "error");
  });

  test("network error / 5xx on GET → stays pending (row untouched, backoff path)", async () => {
    db.prepare("INSERT INTO sieve_scrapes (session_id, instruction, status, expected_turn, turns_seen, created_at, updated_at) VALUES (?, 'i', 'running', 0, 0, ?, ?)").run("ses_net", Date.now(), Date.now());
    const down = new Error("ECONNRESET");
    const rec = recorder(down, json(503, { error: "unavailable" }));
    const out1 = await sieve.pollScrape("ses_net", { client: clientOf(rec.fetchFn), autoSchedule: false });
    assert.equal(out1.kind, "pending");
    const out2 = await sieve.pollScrape("ses_net", { client: clientOf(rec.fetchFn), autoSchedule: false });
    assert.equal(out2.kind, "pending");
    assert.equal(sieve.getScrape("ses_net")?.status, "running");
  });

  test("follow-up: turn expectation is recorded BEFORE the POST hits the wire", async () => {
    // Seed a completed first run with turns_seen = 1.
    db.prepare("INSERT INTO sieve_scrapes (session_id, instruction, status, expected_turn, turns_seen, created_at, updated_at) VALUES (?, 'i', 'done', 0, 1, ?, ?)").run("ses_fu", Date.now(), Date.now());

    let expectedAtPostTime = -1;
    let statusAtPostTime = "";
    const fetchFn: FetchLike = async (url, init) => {
      const row = sieve.getScrape("ses_fu");
      expectedAtPostTime = row?.expected_turn ?? -1;
      statusAtPostTime = row?.status ?? "";
      return json(202, { status: "queued" });
    };
    const result = await sieve.sendFollowUp(
      "ses_fu",
      { instruction: "now the authors" },
      { client: clientOf(fetchFn), autoSchedule: false, sleep: noSleep },
    );
    assert.equal(result.expectedTurn, 2);
    assert.equal(expectedAtPostTime, 2, "expected_turn must be recorded before the POST");
    assert.equal(statusAtPostTime, "running");
    assert.equal(sieve.getScrape("ses_fu")?.expected_turn, 2);
  });

  test("follow-up: 409 waits then resends, expectation counted once", async () => {
    db.prepare("INSERT INTO sieve_scrapes (session_id, instruction, status, expected_turn, turns_seen, created_at, updated_at) VALUES (?, 'i', 'done', 0, 1, ?, ?)").run("ses_409", Date.now(), Date.now());
    const { calls, fetchFn } = recorder(json(409, { error: "turn in flight" }), json(202, { status: "queued" }));
    const result = await sieve.sendFollowUp(
      "ses_409",
      { instruction: "more" },
      { client: clientOf(fetchFn), autoSchedule: false, sleep: noSleep },
    );
    assert.equal(calls.length, 2, "409 must be resent after a wait");
    assert.equal(result.expectedTurn, 2);
    assert.equal(sieve.getScrape("ses_409")?.expected_turn, 2, "expectation must not double-count");
  });

  test("follow-up: a definite 400 rolls the expectation back", async () => {
    db.prepare("INSERT INTO sieve_scrapes (session_id, instruction, status, expected_turn, turns_seen, created_at, updated_at) VALUES (?, 'i', 'done', 0, 1, ?, ?)").run("ses_400", Date.now(), Date.now());
    const { calls, fetchFn } = recorder(json(400, { error: "bad instruction" }));
    await assert.rejects(
      sieve.sendFollowUp("ses_400", { instruction: "x" }, { client: clientOf(fetchFn), autoSchedule: false, sleep: noSleep }),
      (err: unknown) => err instanceof sieve.SieveError && err.kind === "bad_request",
    );
    assert.equal(calls.length, 1);
    const row = sieve.getScrape("ses_400");
    assert.equal(row?.expected_turn, 1, "baseline restored");
    assert.equal(row?.status, "done", "previous status restored");
  });

  test("follow-up completion requires done AND turns advanced", async () => {
    db.prepare("INSERT INTO sieve_scrapes (session_id, instruction, status, expected_turn, turns_seen, created_at, updated_at) VALUES (?, 'i', 'running', 2, 1, ?, ?)").run("ses_turn", Date.now(), Date.now());

    // done, but turns still at baseline → still pending (would be the old answer).
    const stale = recorder(json(200, { status: "done", turns: 1, files: [] }));
    const out1 = await sieve.pollScrape("ses_turn", { client: clientOf(stale.fetchFn), autoSchedule: false });
    assert.equal(out1.kind, "pending");
    assert.notEqual(sieve.getScrape("ses_turn")?.status, "done");

    // done with turns advanced → completes.
    const fresh = recorder(json(200, { status: "done", turns: 2, files: [], result: { answer: "fresh" } }));
    const out2 = await sieve.pollScrape("ses_turn", { client: clientOf(fresh.fetchFn), autoSchedule: false });
    assert.equal(out2.kind, "done");
    const row = sieve.getScrape("ses_turn");
    assert.equal(row?.status, "done");
    assert.equal(row?.turns_seen, 2);
  });

  test("401 on poll marks the row with actionable guidance", async () => {
    db.prepare("INSERT INTO sieve_scrapes (session_id, instruction, status, expected_turn, turns_seen, created_at, updated_at) VALUES (?, 'i', 'running', 0, 0, ?, ?)").run("ses_401", Date.now(), Date.now());
    const rec = recorder(json(401, { error: "revoked" }));
    const out = await sieve.pollScrape("ses_401", { client: clientOf(rec.fetchFn), autoSchedule: false });
    assert.equal(out.kind, "error");
    const row = sieve.getScrape("ses_401");
    assert.equal(row?.status, "error");
    assert.match(row?.error ?? "", /401/);
    assert.match(row?.error ?? "", /device login/);
  });
});

/* ------------------------------------------------------------------ */
/* 7. Secret store                                                     */
/* ------------------------------------------------------------------ */

describe("secret store", () => {
  test("env takes precedence and unconfigured stays null", () => {
    delete process.env.SIEVE_API_KEY;
    // No env, no file in the throwaway data dir → not configured.
    assert.equal(sieve.loadSieveApiKey(), null);
    process.env.SIEVE_API_KEY = "env-key";
    assert.equal(sieve.loadSieveApiKey(), "env-key");
    delete process.env.SIEVE_API_KEY;
  });

  test("stored key file is 0600 and loadable", () => {
    sieve.storeSieveApiKey("dc_sk_roundtrip");
    assert.equal(sieve.loadSieveApiKey(), "dc_sk_roundtrip");
    assert.equal(statSync(sieve.sieveKeyFile()).mode & 0o777, 0o600);
    assert.equal(sieve.isSieveConfigured(), true);
  });
});

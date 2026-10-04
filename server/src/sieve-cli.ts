/**
 * Sieve operational CLI — the entry point that talks to the API outside the
 * server runtime.
 *
 *   node src/sieve-cli.ts login                      device-code flow; stores the key (never prints it)
 *   node src/sieve-cli.ts run "<instruction>" [url]  start a run, poll to done, download delivered files
 *   node src/sieve-cli.ts credits                    GET /api/me/credits
 *   node src/sieve-cli.ts status <session_id>        show a recorded run (payload omitted)
 *
 * The API key never appears on stdout/stderr: it is written straight to the
 * project's secret store (server/data/sieve.apikey, mode 0600) or read from the
 * SIEVE_API_KEY environment variable.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SIEVE_BASE_URL } from "./config.ts";
import {
  SieveError,
  buildDeviceCodeRequest,
  buildDeviceTokenRequest,
  classifyDeviceToken,
  getCredits,
  getScrape,
  isSieveConfigured,
  loadPendingDevice,
  makeClient,
  mapHttpError,
  parseDeviceCodeResponse,
  sendFollowUp,
  sieveKeyFile,
  startScrape,
  clearPendingDevice,
  savePendingDevice,
  storeSieveApiKey,
  waitForScrape,
  downloadFile,
  type DeviceCodeSession,
  type FetchLike,
  type PollOutcome,
} from "./sieve.ts";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.MERIDIAN_DATA_DIR ?? join(here, "..", "data");

/** Self-reported tool name shown on the approval page. */
const CLIENT_NAME = "Freebuff";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const deviceFetch: FetchLike = (url, init) => fetch(url, init);

async function safeJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function fail(message: string): never {
  console.error(`[sieve] ${message}`);
  process.exit(1);
}

/* ------------------------------------------------------------------ */
/* login — device-code flow                                            */
/* ------------------------------------------------------------------ */

async function requestDeviceCode(): Promise<DeviceCodeSession> {
  const client = { baseUrl: SIEVE_BASE_URL, fetchFn: deviceFetch };
  const { url, init } = buildDeviceCodeRequest(CLIENT_NAME, client);
  let lastError = "unknown error";
  for (let attempt = 1; attempt <= 5; attempt++) {
    let res: Response;
    try {
      res = await client.fetchFn(url, init);
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      await sleep(2_000 * attempt);
      continue;
    }
    if (!res.ok) {
      const payload = (await safeJson(res)) as Record<string, unknown> | null;
      const detail = typeof payload?.error === "string" ? payload.error : undefined;
      if (res.status >= 500) {
        lastError = `HTTP ${res.status}`;
        await sleep(2_000 * attempt);
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        // The gate in front of /api/auth/device/code rejected a keyless client:
        // the device flow cannot bootstrap from here.
        throw new SieveError(
          "unauthorized",
          `device/code returned HTTP ${res.status} (${detail ?? "unauthorized"}) — the device flow cannot start from this client. ` +
            "Create a key in Settings → API keys on scrape.usesieve.com and store it as SIEVE_API_KEY " +
            `(file: ${sieveKeyFile()}, mode 0600) instead.`,
          { status: res.status },
        );
      }
      const err = mapHttpError(res.status, null, detail);
      throw err;
    }
    return parseDeviceCodeResponse(await safeJson(res));
  }
  throw new SieveError("network", `could not reach ${SIEVE_BASE_URL}/api/auth/device/code (${lastError})`);
}

async function deviceLogin(): Promise<void> {
  let session: DeviceCodeSession | null = loadPendingDevice();
  if (session && session.expiresAt <= Date.now()) {
    clearPendingDevice();
    session = null;
  }
  let intervalMs = session?.intervalMs ?? 5_000;

  const announce = (s: DeviceCodeSession): void => {
    const ttl = Math.max(0, Math.ceil((s.expiresAt - Date.now()) / 1000));
    console.log(`[sieve] Open this link in your browser and approve:`);
    console.log(`[sieve]   ${s.verificationUriComplete}`);
    console.log(`[sieve] Code: ${s.userCode}   (expires in ${ttl}s, single use)`);
    console.log(`[sieve] Sign in or sign up there, check the code matches, then click Approve.`);
    console.log(`[sieve] Approve ONLY a code you started yourself — the tool name on that page is self-reported.`);
  };

  for (;;) {
    if (!session) {
      session = await requestDeviceCode();
      savePendingDevice(session);
      intervalMs = session.intervalMs;
      announce(session);
    }
    await sleep(intervalMs);
    let res: Response;
    try {
      const { url, init } = buildDeviceTokenRequest(session.deviceCode, { baseUrl: SIEVE_BASE_URL, fetchFn: deviceFetch });
      res = await deviceFetch(url, init);
    } catch {
      console.error("[sieve] network error while polling for approval — retrying");
      continue;
    }
    const outcome = classifyDeviceToken(res.status, await safeJson(res));
    if (outcome.kind === "pending") {
      if (outcome.slowDown) intervalMs += 5_000;
      continue;
    }
    if (outcome.kind === "access_denied") {
      clearPendingDevice();
      fail("access denied — no key was stored");
    }
    if (outcome.kind === "expired") {
      clearPendingDevice();
      session = null;
      console.error("[sieve] code expired — requesting a new one");
      continue;
    }
    if (outcome.kind === "success") {
      storeSieveApiKey(outcome.apiKey);
      clearPendingDevice();
      console.log(`[sieve] key stored in ${sieveKeyFile()} (mode 0600) as SIEVE_API_KEY${outcome.keyName ? ` — key name: ${outcome.keyName}` : ""}`);
      console.log("[sieve] the key itself was not printed or logged");
      return;
    }
    fail(outcome.message);
  }
}

/* ------------------------------------------------------------------ */
/* run — start, poll to done, download files                           */
/* ------------------------------------------------------------------ */

async function runScrape(instruction: string, targetUrls: string[]): Promise<void> {
  const { sessionId } = await startScrape(
    { instruction, targetUrls: targetUrls.length ? targetUrls : undefined },
    { autoSchedule: false }, // waitForScrape owns the loop here; no timer double-polling
  );
  console.log(`[sieve] run accepted — session_id ${sessionId}`);

  const outcome: PollOutcome = await waitForScrape(sessionId, {
    autoSchedule: false,
    onPoll: (o, attempt) => {
      if (o.kind === "pending") console.log(`[sieve] poll ${attempt}: still running`);
    },
  });

  if (outcome.kind === "error") fail(outcome.message);
  if (outcome.kind === "refused") {
    const row = getScrape(sessionId);
    fail(`run refused (code: ${outcome.code}${row?.refusal_code && row.refusal_code !== outcome.code ? `, recorded: ${row.refusal_code}` : ""}) — no run was created`);
  }
  if (outcome.kind !== "done") fail("poll loop ended without a terminal status");

  const data = outcome.data;
  console.log(`[sieve] done — session_id ${sessionId}`);
  if (data.summary) console.log(`[sieve] summary: ${data.summary}`);
  console.log(`[sieve] schema_conformance: ${data.conformance ?? "none"}`);
  if (data.files.length === 0) console.log("[sieve] no files delivered");

  // Download delivered files (relative URLs get the base prefix + Bearer header).
  if (data.files.length > 0) {
    const client = makeClient();
    if (!client) fail("sieve is not configured (SIEVE_API_KEY missing)");
    const dir = join(dataDir, "sieve-downloads", sessionId);
    mkdirSync(dir, { recursive: true });
    for (const file of data.files) {
      try {
        const buf = await downloadFile(sessionId, file);
        const safeName = basename(file.name).replace(/[/\\]/g, "_") || "file";
        writeFileSync(join(dir, safeName), buf);
        console.log(`[sieve] downloaded ${safeName} (${buf.length} bytes) → ${join(dir, safeName)}`);
      } catch (err) {
        const message = err instanceof SieveError ? err.message : String(err);
        console.error(`[sieve] download failed for ${file.name}: ${message}`);
      }
    }
  }

  if (data.conformance === "fail") {
    // Never present "fail" output as clean data.
    console.error("[sieve] schema_conformance=fail — output did not conform after repair; NOT presenting it as clean data");
    if (data.summary) console.error(`[sieve] what could not be obtained: ${data.summary}`);
    process.exit(2);
  }
  if (data.result !== undefined) {
    console.log("[sieve] result:");
    console.log(JSON.stringify(data.result, null, 2));
  }
}

/* ------------------------------------------------------------------ */
/* credits / status                                                    */
/* ------------------------------------------------------------------ */

async function showCredits(): Promise<void> {
  const credits = await getCredits();
  console.log(JSON.stringify(credits, null, 2));
}

function showStatus(sessionId: string): void {
  const row = getScrape(sessionId);
  if (!row) fail(`no recorded scrape session ${sessionId}`);
  console.log(
    JSON.stringify(
      {
        session_id: row.session_id,
        instruction: row.instruction,
        status: row.status,
        expected_turn: row.expected_turn,
        turns_seen: row.turns_seen,
        conformance: row.conformance,
        refusal_code: row.refusal_code,
        error: row.error,
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
      null,
      2,
    ),
  );
}

/* ------------------------------------------------------------------ */

function usage(): void {
  console.log(`usage:
  node src/sieve-cli.ts login
  node src/sieve-cli.ts run "<instruction>" [https://target-url ...]
  node src/sieve-cli.ts followup <session_id> "<instruction>"
  node src/sieve-cli.ts credits
  node src/sieve-cli.ts status <session_id>`);
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === "login") return deviceLogin();
  if (cmd === "run") {
    const instruction = rest[0];
    if (!instruction) fail('run needs an instruction: node src/sieve-cli.ts run "Extract ..." https://example.com');
    return runScrape(instruction, rest.slice(1));
  }
  if (cmd === "followup") {
    const [sessionId, instruction] = rest;
    if (!sessionId || !instruction) fail("followup needs <session_id> and an instruction");
    const result = await sendFollowUp(sessionId, { instruction }, { autoSchedule: false });
    console.log(`[sieve] follow-up recorded — session_id ${result.sessionId}, awaiting turn ${result.expectedTurn}`);
    const outcome = await waitForScrape(sessionId, { autoSchedule: false });
    if (outcome.kind === "done") {
      if (outcome.data.conformance === "fail") {
        console.error("[sieve] schema_conformance=fail — not presenting the output as clean data");
        process.exit(2);
      }
      console.log(JSON.stringify(outcome.data.result ?? outcome.data.summary ?? null, null, 2));
      return;
    }
    if (outcome.kind === "refused") fail(`follow-up refused (code: ${outcome.code})`);
    if (outcome.kind === "error") fail(outcome.message);
    fail("poll loop ended without a terminal status");
  }
  if (cmd === "credits") return showCredits();
  if (cmd === "status") {
    if (!rest[0]) fail("status needs a <session_id>");
    return showStatus(rest[0]);
  }
  usage();
  process.exit(cmd ? 1 : 0);
}

if (!isSieveConfigured() && process.argv[2] !== "login" && process.argv[2] !== undefined) {
  // Stay inert when unconfigured, but the login command is how you configure it.
  console.error("[sieve] not configured — run `node src/sieve-cli.ts login` first (or set SIEVE_API_KEY)");
  process.exit(1);
}

main().catch((err: unknown) => {
  const message = err instanceof SieveError ? `[${err.kind}] ${err.message}` : err instanceof Error ? err.message : String(err);
  console.error(`[sieve] ${message}`);
  process.exit(1);
});

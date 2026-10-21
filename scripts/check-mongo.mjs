#!/usr/bin/env node
/**
 * Zizz — MongoDB connection check.
 *
 * Answers one question: can this machine, with this MONGODB_URI, actually reach the
 * cluster and write to it? Every failure is reported as the thing to change, not as the
 * driver's generic timeout.
 *
 *   node scripts/check-mongo.mjs
 *   MONGODB_URI='mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net/' node scripts/check-mongo.mjs
 *
 * Exits 0 on success, 1 on failure, so CI can gate a deploy on it.
 */
import { createRequire } from 'node:module';
import dns from 'node:dns/promises';
import net from 'node:net';

const require = createRequire(import.meta.url);

let MongoClient;
try {
  ({ MongoClient } = require('mongodb'));
} catch {
  fail('The mongodb driver is not installed. Run `npm --prefix server install` first.');
}

const RAW = (process.env.MONGODB_URI ?? process.env.MONGO_URI ?? '').trim();
const DB_NAME = process.env.MONGODB_DB ?? 'zizz';

const ok   = (m) => console.log(`  \x1b[32m✓\x1b[0m ${m}`);
const warn = (m) => console.log(`  \x1b[33m!\x1b[0m ${m}`);
const bad  = (m) => console.log(`  \x1b[31m✗\x1b[0m ${m}`);

function fail(message, hint) {
  bad(message);
  if (hint) console.log(`\n    ${hint}`);
  process.exit(1);
}

const redact = (u) => u.replace(/\/\/([^:/?#]+):([^@]+)@/, '//$1:***@');
const hostOf = (u) => (/^mongodb(?:\+srv)?:\/\/(?:[^@]*@)?([^/?]+)/.exec(u) ?? [, 'unknown'])[1];

console.log('\nZizz — MongoDB connection check\n');

/* ── 1. Is the URI present and well-formed? ─────────────────────── */
if (!RAW) {
  fail(
    'MONGODB_URI is not set.',
    'Get the string from Atlas → Connect → Drivers, then either export it or put it in\n' +
    '    .env.local as MONGODB_URI=mongodb+srv://user:password@cluster0.xxxxx.mongodb.net/',
  );
}
ok(`MONGODB_URI is set → ${redact(RAW)}`);
ok(`Target database: ${DB_NAME}`);

if (/<[^>]*(password|db_password)[^>]*>/i.test(RAW)) {
  fail(
    'The URI still contains the Atlas placeholder "<db_password>".',
    'Replace it with the real database-user password, percent-encoding any of : / ? # [ ] @',
  );
}

const isSrv = RAW.startsWith('mongodb+srv://');
if (!isSrv && !RAW.startsWith('mongodb://')) {
  fail('The URI must start with "mongodb+srv://" (Atlas) or "mongodb://" (self-hosted).');
}

const host = hostOf(RAW);
if (isSrv && host.includes(':')) {
  fail(
    `A "mongodb+srv://" URI must not carry a port, but the host is "${host}".`,
    'Drop the port — the SRV record supplies it.',
  );
}

const creds = /^mongodb(?:\+srv)?:\/\/([^@]*)@/.exec(RAW)?.[1];
if (creds) {
  const password = creds.slice(creds.indexOf(':') + 1);
  const offenders = [...new Set(password.match(/[/?#[\]@]/g) ?? [])];
  if (offenders.length) {
    fail(
      `The password contains ${offenders.join(' ')} unencoded, which breaks URI parsing.`,
      'Percent-encode it: ' + offenders.map(c => `${c} → ${encodeURIComponent(c)}`).join(', '),
    );
  }
  ok('Credentials are present and safely encoded');
} else {
  warn('No credentials in the URI — expected for a local mongod, not for Atlas');
}

/* ── 2. Does the hostname resolve? ──────────────────────────────── */
if (isSrv) {
  const srvName = `_mongodb._tcp.${host}`;
  try {
    const records = await dns.resolveSrv(srvName);
    ok(`SRV ${srvName} → ${records.length} node(s): ${records.map(r => `${r.name}:${r.port}`).join(', ')}`);
  } catch (err) {
    fail(
      `Could not resolve SRV record ${srvName} (${err.code ?? err.message}).`,
      'Either the cluster hostname is wrong — check it against Atlas → Connect — or this\n' +
      '    network does not permit outbound DNS SRV queries. Sandboxes and some corporate\n' +
      '    networks block them; try from a machine with unrestricted DNS.',
    );
  }
} else {
  try {
    const { address } = await dns.lookup(host.split(':')[0]);
    ok(`${host} resolves to ${address}`);
  } catch (err) {
    fail(`Could not resolve ${host} (${err.code ?? err.message}).`);
  }
}

/* ── 3. Is port 27017 egress open at all? ───────────────────────── */
const probe = (h, p, ms = 6000) => new Promise((resolve) => {
  const s = net.connect({ host: h, port: p });
  const t = setTimeout(() => { s.destroy(); resolve('timeout'); }, ms);
  s.on('connect', () => { clearTimeout(t); s.destroy(); resolve('open'); });
  s.on('error', (e) => { clearTimeout(t); resolve(e.code ?? 'error'); });
});

if (isSrv) {
  const [first] = await dns.resolveSrv(`_mongodb._tcp.${host}`);
  const state = await probe(first.name, first.port);
  if (state === 'open') ok(`TCP ${first.name}:${first.port} is reachable`);
  else {
    fail(
      `TCP ${first.name}:${first.port} is not reachable (${state}).`,
      'This is a network block, not a credentials problem. Either this machine\'s IP is not\n' +
      '    in Atlas → Network Access, or outbound 27017 is firewalled here.',
    );
  }
}

/* ── 4. Can we authenticate and write? ──────────────────────────── */
const client = new MongoClient(RAW, {
  serverSelectionTimeoutMS: 15_000,
  connectTimeoutMS: 15_000,
  appName: 'zizz-check',
});

try {
  await client.connect();
  ok('Connected');

  const db = client.db(DB_NAME);
  const started = Date.now();
  await db.command({ ping: 1 });
  ok(`Ping succeeded in ${Date.now() - started}ms — credentials accepted`);

  // A read proves auth; a write proves the user has more than read-only access, which is
  // the difference between "login works" and "registration works".
  const probeCol = db.collection('_zizz_connection_check');
  const { insertedId } = await probeCol.insertOne({ at: new Date(), by: 'check-mongo' });
  await probeCol.deleteOne({ _id: insertedId });
  ok(`Write + delete succeeded — the user has readWrite on "${DB_NAME}"`);

  const names = await db.listCollections().toArray();
  ok(`Collections present: ${names.length ? names.map(c => c.name).join(', ') : '(none yet)'}`);

  const userCount = names.some(c => c.name === 'users')
    ? await db.collection('users').countDocuments()
    : 0;
  ok(`Registered accounts: ${userCount}`);

  console.log('\n\x1b[32mMongoDB is reachable and writable. The app will persist data here.\x1b[0m\n');
  await client.close();
  process.exit(0);
} catch (err) {
  const msg = err?.message ?? String(err);
  bad(`Connection failed: ${msg}`);

  let hint;
  if (/bad auth|Authentication failed/i.test(msg)) {
    hint = 'Atlas rejected the credentials. Check the database user under\n' +
           '    Atlas → Database Access. Note that a database user is NOT your Atlas login,\n' +
           '    and the password must be percent-encoded in the URI.';
  } else if (/not authorized/i.test(msg)) {
    hint = `The user authenticated but has no access to "${DB_NAME}".\n` +
           '    Grant readWrite under Atlas → Database Access → Edit → Database privileges.';
  } else if (/timed out|server selection|ETIMEDOUT/i.test(msg)) {
    hint = 'No server answered. Usually: this IP is not in Atlas → Network Access, the\n' +
           '    cluster is paused (free tier pauses after 60 days idle), or 27017 is blocked.\n' +
           '    Serverless hosts have no fixed IP, so they need 0.0.0.0/0.';
  } else {
    hint = 'Check MONGODB_URI, Atlas → Network Access, and that the cluster is running.';
  }
  console.log(`\n    ${hint}\n`);
  try { await client.close(); } catch { /* already down */ }
  process.exit(1);
}

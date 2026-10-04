/**
 * Zizz — Auth primitives: scrypt password hashing + HS256 JWT.
 * Rewritten for MongoDB — no external deps.
 */
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import type { Request, Response, NextFunction } from 'express';
import { users, type UserDoc } from './db.ts';
import { ObjectId } from 'mongodb';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.ZIZZ_DATA_DIR ?? join(here, '..', 'data');
mkdirSync(dataDir, { recursive: true });
const secretFile = join(dataDir, 'jwt.secret');

function loadSecret(): string {
  if (process.env.ZIZZ_JWT_SECRET) return process.env.ZIZZ_JWT_SECRET;
  if (existsSync(secretFile)) return readFileSync(secretFile, 'utf8').trim();
  const secret = randomBytes(48).toString('hex');
  writeFileSync(secretFile, secret, { mode: 0o600 });
  return secret;
}
const SECRET = loadSecret();

const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/* ------------------------------------------------------------------ */
/* Passwords                                                           */
/* ------------------------------------------------------------------ */

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

/* ------------------------------------------------------------------ */
/* JWT (HS256)                                                         */
/* ------------------------------------------------------------------ */

const b64u = (buf: Buffer | string): string => Buffer.from(buf).toString('base64url');

export function signToken(userId: string): string {
  const header  = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64u(JSON.stringify({ sub: userId, iat: Date.now(), exp: Date.now() + TOKEN_TTL_MS }));
  const sig     = createHmac('sha256', SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

export function verifyToken(token: string): { userId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expected = createHmac('sha256', SECRET).update(`${header}.${payload}`).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof claims.sub !== 'string' || typeof claims.exp !== 'number') return null;
    if (claims.exp < Date.now()) return null;
    return { userId: claims.sub };
  } catch { return null; }
}

/* ------------------------------------------------------------------ */
/* Express middleware                                                  */
/* ------------------------------------------------------------------ */

export interface AuthedRequest extends Request {
  user: UserDoc & { _id: ObjectId };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization ?? '';
  const token  = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) { res.status(401).json({ error: 'unauthorized', message: 'Missing access token.' }); return; }

  const claims = verifyToken(token);
  if (!claims) { res.status(401).json({ error: 'invalid_token', message: 'Token expired or invalid.' }); return; }

  let oid: ObjectId;
  try { oid = new ObjectId(claims.userId); } catch {
    res.status(401).json({ error: 'invalid_token', message: 'Invalid token subject.' }); return;
  }

  const user = await users().findOne({ _id: oid });
  if (!user) { res.status(401).json({ error: 'unauthorized', message: 'Account no longer exists.' }); return; }

  (req as AuthedRequest).user = user as UserDoc & { _id: ObjectId };
  next();
}

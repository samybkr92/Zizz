import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

/**
 * Session state.
 *
 * Auth failures surface as real errors. An earlier version fell back to a local "demo"
 * session whenever a request failed, which minted a token the server rejects — every
 * authenticated call then failed and the terminal looked broken for no visible reason.
 * It is better to tell the user the API is unreachable than to fake a login.
 */

export const API: string = import.meta.env.VITE_API_URL ?? '';

export interface User {
  id: string;
  email: string;
  name: string;
  country: string;
  country_code?: string;
  main_currency: string;
  symbol: string;
  currency_name?: string;
  decimals?: number;
  initial_balance?: number;
}

interface AuthCtx {
  user: User | null;
  token: string | null;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string, country: string) => Promise<void>;
  logout: () => void;
  loading: boolean;
}

const Ctx = createContext<AuthCtx | null>(null);

const TOKEN_KEY = 'zizz_token';
const USER_KEY = 'zizz_user';

function readStoredUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function persist(token: string, user: User): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch { /* private mode: the session still works for this tab */ }
}

/** Turn a failed auth response into the clearest message we can give the user. */
async function describeFailure(r: Response): Promise<string> {
  const body = await r.json().catch(() => null) as { message?: string } | null;
  if (body?.message) return body.message;
  if (r.status === 401) return 'Invalid email or password.';
  if (r.status === 409) return 'An account with this email already exists.';
  if (r.status >= 500) return 'The server had a problem completing that. Try again shortly.';
  return 'That request was not accepted.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(readStoredUser);
  const [token, setToken] = useState<string | null>(() => {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  });
  const [loading, setLoading] = useState<boolean>(() => {
    try { return Boolean(localStorage.getItem(TOKEN_KEY)); } catch { return false; }
  });

  const clear = useCallback(() => {
    setToken(null);
    setUser(null);
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch { /* nothing to clear */ }
  }, []);

  // Revalidate a stored token on load. A network failure keeps the cached session so a
  // brief outage does not sign the user out; an explicit rejection does clear it.
  useEffect(() => {
    if (!token) { setLoading(false); return; }
    let live = true;
    (async () => {
      try {
        const r = await fetch(`${API}/api/me`, { headers: { Authorization: `Bearer ${token}` } });
        if (!live) return;
        if (r.ok) {
          const data = await r.json() as { user: User };
          setUser(data.user);
          persist(token, data.user);
        } else if (r.status === 401) {
          clear();
        }
      } catch {
        /* offline: keep whatever was cached */
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [token, clear]);

  async function post(path: string, body: unknown): Promise<{ token: string; user: User }> {
    let r: Response;
    try {
      r = await fetch(`${API}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error('Could not reach the Zizz server. Check your connection and try again.');
    }
    if (!r.ok) throw new Error(await describeFailure(r));
    return await r.json() as { token: string; user: User };
  }

  async function login(email: string, password: string): Promise<void> {
    const data = await post('/api/auth/login', { email, password });
    setToken(data.token);
    setUser(data.user);
    persist(data.token, data.user);
  }

  async function register(name: string, email: string, password: string, country: string): Promise<void> {
    const data = await post('/api/auth/register', { name, email, password, country });
    setToken(data.token);
    setUser(data.user);
    persist(data.token, data.user);
  }

  return (
    <Ctx.Provider value={{ user, token, login, register, logout: clear, loading }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
